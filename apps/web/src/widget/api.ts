/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/widget/api.ts
 * TUJUAN  : Semua panggilan widget ke server: ambil config bisnis, kirim
 *           pesan atau klik tombol, kirim booking. Termasuk bentuk config
 *           publik yang diterima widget.
 * BAGIAN  : 1 Bentuk config publik  2 Klien API
 * KALAU DIMINTA MENGUBAH
 *   - Batas waktu tunggu (30 detik): BAGIAN 2 (TIMEOUT_MS)
 * ========================================================================== */
import type { Action, Block, ChatReply, Intake, Lang, LText, Turn } from "@frontdesk/core/types";

// ===== BAGIAN 1: Public config =====
type Hours = Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", Array<[string, string]>>;

export interface PublicConfig {
  slug: string;
  name: string;
  demo: boolean;
  vertical: string;
  brand: { color: string; ink: string; initials: string; tagline: LText };
  contact: { whatsapp: string; phone: string; email?: string; area: LText };
  locale: { timezone: string; currency: string; currencySymbol: string; defaultLang: Lang; languages: Lang[]; phonePrefix: string };
  hours: Hours;
  replyPromise: LText;
  trust: LText[];
  widget: { launcher: LText; greeting: LText; nudge?: { text: LText; delaySeconds: number }; position: "right" | "left"; showPoweredBy: boolean };
  hasProblems: boolean;
  retentionDays: number;
}

export interface ContactInput {
  name: string;
  phone: string;
  email?: string;
  preferred: "whatsapp" | "call";
  note?: string;
}

// ===== BAGIAN 2: API client =====
const TIMEOUT_MS = 30_000;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reply?: ChatReply,
  ) {
    super(message);
  }
}

export function createApi(base: string, slug: string) {
  const url = (path: string) => `${base.replace(/\/+$/, "")}/api/t/${encodeURIComponent(slug)}${path}`;
  async function call<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(url(path), { ...init, headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new ApiError("network", 0);
    }
    const body = (await res.json().catch(() => undefined)) as T & { error?: string };
    // Rate-limited chat replies still carry blocks to show.
    if (!res.ok) throw new ApiError(body?.error ?? `HTTP ${res.status}`, res.status, (body as unknown as ChatReply)?.blocks ? (body as unknown as ChatReply) : undefined);
    return body;
  }
  return {
    config: () => call<PublicConfig>("/config"),
    chat: (body: { sessionId: string; lang: Lang; message?: string; action?: Action; intake: Intake; history: Turn[] }) =>
      call<ChatReply>("/chat", { method: "POST", body: JSON.stringify(body) }),
    job: (body: { sessionId: string; lang: Lang; intake: Intake; contact: ContactInput; consent: true; website?: string }) =>
      call<{ ok: true; ref: string; block: Block | null }>("/jobs", { method: "POST", body: JSON.stringify(body) }),
  };
}
export type Api = ReturnType<typeof createApi>;
