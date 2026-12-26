/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/summary.ts
 * TUJUAN  : Teks ringkasan booking: pesan WhatsApp yang sudah terisi untuk
 *           pengunjung, ringkasan untuk pemilik (Telegram, email, webhook),
 *           kartu darurat, dan nomor referensi job.
 * BAGIAN  : 1 Link WhatsApp  2 Baris ringkasan  3 Pesan WhatsApp pengunjung
 *           4 Ringkasan untuk pemilik  5 Deteksi dan kartu darurat
 *           6 Nomor referensi
 * KALAU DIMINTA MENGUBAH
 *   - Isi pesan WhatsApp: BAGIAN 3
 *   - Isi notifikasi ke pemilik: BAGIAN 4
 *   - Cara mencocokkan kata darurat: BAGIAN 5 (normalize)
 * ========================================================================== */
import type { Block, Intake } from "./contract";
import { estimateFor, summaryRows } from "./intake";
import { formatMoney } from "./pricing";
import type { Emergency, Tenant } from "./schema";
import { pick, type Lang } from "./text";
import { t } from "./ui";

// ===== BAGIAN 1: WhatsApp link =====
export function whatsappUrl(number: string, text: string): string {
  return `https://wa.me/${number.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

// ===== BAGIAN 2: Summary lines =====
export function bookingLines(tenant: Tenant, s: Intake, lang: Lang): string[] {
  const lines = summaryRows(tenant, s, lang).map((r) => `${r.label}: ${r.value}`);
  const est = estimateFor(tenant, s, lang);
  if (est) lines.push(`${t(lang, "est_title")}: ${est.kind === "exact" ? "" : `${t(lang, "est_from")} `}${formatMoney(est.total, est.symbol)}`);
  return lines;
}

// ===== BAGIAN 3: The visitor's WhatsApp message =====
export interface ContactInfo {
  name: string;
  phone: string;
  email?: string;
  preferred: "whatsapp" | "call";
  note?: string;
}

export function customerWhatsappText(tenant: Tenant, s: Intake, lang: Lang, extra: { ref?: string; name?: string; note?: string } = {}): string {
  const lines = [t(lang, "wa_intro", { business: tenant.name }), ...bookingLines(tenant, s, lang).map((l) => `• ${l}`)];
  if (extra.note) lines.push(`• ${extra.note}`);
  if (extra.ref) lines.push(`${t(lang, "job_ref")}: ${extra.ref}`);
  if (extra.name) lines.push(`(${extra.name})`);
  return lines.join("\n");
}

export function questionWhatsappText(tenant: Tenant, question: string, lang: Lang): string {
  return `${t(lang, "wa_question", { business: tenant.name })}\n${question.slice(0, 300)}`;
}

// ===== BAGIAN 4: The owner's summary (always in the business's own language) =====
export interface JobSummaryInput {
  ref: string;
  intake: Intake;
  contact: ContactInfo;
  lang: Lang;
  afterHours: boolean;
}

export function ownerText(tenant: Tenant, job: JobSummaryInput): string {
  const lang = tenant.locale.defaultLang;
  const head = `New booking request ${job.ref}${job.afterHours ? " (after hours)" : ""}`;
  const contact = [
    `Name: ${job.contact.name}`,
    `Phone: ${job.contact.phone} (prefers ${job.contact.preferred === "whatsapp" ? "WhatsApp" : "a call"})`,
    ...(job.contact.email ? [`Email: ${job.contact.email}`] : []),
    ...(job.contact.note ? [`Note: ${job.contact.note}`] : []),
    `Customer language: ${job.lang}`,
  ];
  const issue = tenant.issues.find((i) => i.id === job.intake.issue);
  return [head, "", ...(issue ? [`Problem: ${pick(issue.label, lang)}`] : []), ...bookingLines(tenant, job.intake, lang), "", ...contact].join("\n");
}

// ===== BAGIAN 5: Emergencies =====
/** Lowercase, no accents, single spaces: "GAS  Leak!" and "gas leak" match the same phrase. */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function matchEmergency(tenant: Tenant, text: string): Emergency | undefined {
  const hay = ` ${normalize(text)} `;
  return tenant.emergencies.find((e) =>
    e.phrases.some((p) => {
      const needle = normalize(p);
      // Scripts without spaces (Chinese) match anywhere; others match whole words.
      return /[㐀-鿿]/.test(needle) ? hay.includes(needle) : hay.includes(` ${needle} `);
    }),
  );
}

export function emergencyBlock(tenant: Tenant, e: Emergency, lang: Lang): Block {
  return {
    type: "emergency",
    title: pick(e.title, lang),
    steps: e.steps.map((s) => pick(s, lang)),
    contacts: e.contacts.map((c) => ({ label: pick(c.label, lang), phone: c.phone, tel: `tel:${c.phone.replace(/[^\d+]/g, "")}` })),
    after: t(lang, "emergency_after"),
    action: { label: t(lang, "emergency_book"), action: { type: "start", flow: "problem" }, tone: "default" },
  };
}

// ===== BAGIAN 6: Reference numbers =====
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // no 0/O, 1/I: easy to read out on the phone

export function makeRef(prefix: string, random: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < 4; i++) code += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return `${prefix}-${code}`;
}
