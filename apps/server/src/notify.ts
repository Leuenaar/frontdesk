/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/notify.ts
 * TUJUAN  : Memberi tahu pemilik bisnis saat ada booking baru, lewat
 *           Telegram, email (SMTP), dan/atau webhook (untuk n8n, Zapier,
 *           HubSpot). Rahasia (token bot, URL webhook) dibaca dari .env
 *           sesuai nama yang ditulis di tenant.json. Gagal kirim tidak
 *           pernah menggagalkan booking; statusnya dicatat di job.
 * BAGIAN  : 1 Bentuk pengirim  2 Telegram  3 Email  4 Webhook (dengan tanda
 *           tangan HMAC)  5 Mengirim ke semua saluran
 * KALAU DIMINTA MENGUBAH
 *   - Isi pesan: packages/core/src/summary.ts (ownerText)
 *   - Batas waktu kirim (8 detik): BAGIAN 1 (TIMEOUT_MS)
 * ========================================================================== */
import { createHmac } from "node:crypto";
import nodemailer from "nodemailer";
import { ownerText, type Tenant } from "@frontdesk/core";
import type { JobRecord } from "./store/types";

// ===== BAGIAN 1: Sender shape =====
const TIMEOUT_MS = 8000;
type Outcome = "sent" | "failed" | "off";

export interface NotifyDeps {
  env: Record<string, string | undefined>;
  fetchFn?: typeof fetch;
  smtp?: { host: string; port: number; user?: string; pass?: string; from: string };
  /** Replaces the SMTP sender in tests. */
  sendMail?: (msg: { from: string; to: string; subject: string; text: string }) => Promise<void>;
  publicUrl?: string;
  log?: (message: string) => void;
}

// ===== BAGIAN 2: Telegram =====
async function telegram(token: string, chatId: string, text: string, fetchFn: typeof fetch): Promise<void> {
  const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Telegram HTTP ${res.status}`);
}

// ===== BAGIAN 3: Email =====
async function email(deps: NotifyDeps, to: string, subject: string, text: string): Promise<void> {
  if (deps.sendMail) return deps.sendMail({ from: deps.smtp?.from ?? "test", to, subject, text });
  if (!deps.smtp) throw new Error("SMTP is not configured (SMTP_HOST)");
  const transport = nodemailer.createTransport({
    host: deps.smtp.host,
    port: deps.smtp.port,
    secure: deps.smtp.port === 465,
    ...(deps.smtp.user ? { auth: { user: deps.smtp.user, pass: deps.smtp.pass ?? "" } } : {}),
    connectionTimeout: TIMEOUT_MS,
  });
  await transport.sendMail({ from: deps.smtp.from, to, subject, text });
}

// ===== BAGIAN 4: Webhook with an HMAC signature =====
export function signBody(body: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
}

async function webhook(url: string, secret: string | undefined, payload: unknown, fetchFn: typeof fetch): Promise<void> {
  const body = JSON.stringify(payload);
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "Frontdesk/1.0", ...(secret ? { "x-frontdesk-signature": signBody(body, secret) } : {}) },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Webhook HTTP ${res.status}`);
}

// ===== BAGIAN 5: Sending to every channel =====
export async function notifyOwner(tenant: Tenant, job: JobRecord, deps: NotifyDeps): Promise<Record<string, Outcome>> {
  const fetchFn = deps.fetchFn ?? fetch;
  const log = deps.log ?? (() => {});
  const text = ownerText(tenant, { ref: job.ref, intake: job.intake, contact: job.contact, lang: job.lang, afterHours: job.afterHours });
  const withLink = deps.publicUrl ? `${text}\n\nDashboard: ${deps.publicUrl}/admin?tenant=${tenant.slug}` : text;
  const n = tenant.notify;
  const env = deps.env;
  const tasks: Array<[string, () => Promise<void>] | [string, null]> = [];

  if (n.telegram) {
    const token = env[n.telegram.botTokenEnv];
    const chat = env[n.telegram.chatIdEnv];
    tasks.push(["telegram", token && chat ? () => telegram(token, chat, withLink, fetchFn) : null]);
  }
  if (n.email) {
    const to = env[n.email.toEnv];
    tasks.push(["email", to ? () => email(deps, to, `New booking request ${job.ref}: ${job.serviceName}`, withLink) : null]);
  }
  if (n.webhook) {
    const url = env[n.webhook.urlEnv];
    const secret = n.webhook.secretEnv ? env[n.webhook.secretEnv] : undefined;
    tasks.push(["webhook", url ? () => webhook(url, secret, { event: "job.created", job, summary: text }, fetchFn) : null]);
  }

  const results = await Promise.all(
    tasks.map(async ([name, run]): Promise<[string, Outcome]> => {
      if (!run) return [name, "off"];
      try {
        await run();
        return [name, "sent"];
      } catch (e) {
        // The reason is logged without the job's personal details.
        log(`notify ${tenant.slug} ${job.ref} ${name} failed: ${e instanceof Error ? e.message : String(e)}`);
        return [name, "failed"];
      }
    }),
  );
  return Object.fromEntries(results);
}
