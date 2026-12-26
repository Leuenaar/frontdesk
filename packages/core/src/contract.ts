/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/contract.ts
 * TUJUAN  : Kontrak antara widget dan server: bentuk aksi (tombol yang
 *           diklik), status booking (intake), blok balasan yang digambar
 *           widget, dan aturan validasi permintaan.
 * BAGIAN  : 1 Aksi  2 Status booking  3 Blok balasan  4 Balasan chat
 *           5 Riwayat percakapan  6 Validasi permintaan chat  7 Validasi job
 * KALAU DIMINTA MENGUBAH
 *   - Menambah jenis blok baru: BAGIAN 3, lalu gambar di apps/web/src/widget/blocks
 *   - Batas panjang pesan (500): BAGIAN 6 (MAX_MESSAGE)
 * ========================================================================== */
import { z } from "zod";
import type { Estimate } from "./pricing";
import { SLOTS, WHENS, type Slot, type When } from "./schema";
import { LANGS, type Lang } from "./text";

// ===== BAGIAN 1: Actions (a tapped button) =====
export const FLOWS = ["price", "problem", "book", "question"] as const;
export type Flow = (typeof FLOWS)[number];
export const FIELDS = ["issue", "service", "qty", "when", "date", "slot", "area"] as const;
export type Field = (typeof FIELDS)[number];

export type Action =
  | { type: "start"; flow: Flow }
  | { type: "set"; field: Field; value: string | number }
  | { type: "clear"; field: Field }
  | { type: "back" }
  | { type: "book" }
  | { type: "edit" }
  | { type: "human" }
  | { type: "restart" };

export const actionSchema: z.ZodType<Action> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), flow: z.enum(FLOWS) }),
  z.object({ type: z.literal("set"), field: z.enum(FIELDS), value: z.union([z.string().max(40), z.number().int().min(1).max(10000)]) }),
  z.object({ type: z.literal("clear"), field: z.enum(FIELDS) }),
  z.object({ type: z.literal("back") }),
  z.object({ type: z.literal("book") }),
  z.object({ type: z.literal("edit") }),
  z.object({ type: z.literal("human") }),
  z.object({ type: z.literal("restart") }),
]);

// ===== BAGIAN 2: Booking state, kept by the browser and checked by the server =====
export interface Intake {
  flow?: Flow;
  issue?: string;
  service?: string;
  qty?: number;
  when?: When;
  date?: string;
  slot?: Slot;
  area?: string;
  /** collect = still choosing; contact = estimate accepted, form shown; done = request sent. */
  stage?: "collect" | "contact" | "done";
  ref?: string;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const intakeSchema: z.ZodType<Intake> = z
  .object({
    flow: z.enum(FLOWS).optional(),
    issue: z.string().max(40).optional(),
    service: z.string().max(40).optional(),
    qty: z.number().int().min(1).max(10000).optional(),
    when: z.enum(WHENS).optional(),
    date: isoDate.optional(),
    slot: z.enum(SLOTS).optional(),
    area: z.string().max(40).optional(),
    stage: z.enum(["collect", "contact", "done"]).optional(),
    ref: z.string().max(20).optional(),
  })
  .strict();

// ===== BAGIAN 3: Reply blocks the widget draws =====
export interface Choice {
  label: string;
  hint?: string;
  badge?: string;
  price?: string;
  action: Action;
  tone?: "default" | "primary" | "whatsapp" | "quiet";
}

export type Block =
  | { type: "text"; text: string; tone?: "plain" | "muted" | "note" }
  | { type: "choices"; options: Choice[]; layout: "grid" | "list" | "pills" }
  | { type: "progress"; n: number; total: number; label: string; fill: number }
  | { type: "qty"; question: string; unit: string; presets: number[]; max: number; moreLabel: string; customLabel: string }
  | { type: "date"; label: string; min: string; max: string }
  | {
      type: "estimate";
      title: string;
      estimate: Estimate;
      formatted: { lines: Array<{ label: string; detail?: string; amount: string }>; subtotal: string; tax?: string; taxLabel?: string; total: string; totalLabel: string };
      summary: Array<{ label: string; value: string }>;
      calcNote: string;
      actions: Choice[];
    }
  | { type: "contact"; title: string; summary: string; phonePrefix: string; consent: string }
  | { type: "job"; title: string; ref: string; refLabel: string; summary: string[]; nextTitle: string; next: string[]; whatsapp: { url: string; label: string }; afterHours?: string; demo?: string }
  | { type: "emergency"; title: string; steps: string[]; contacts: Array<{ label: string; phone: string; tel: string }>; after: string; action?: Choice }
  | { type: "sources"; label: string; items: Array<{ title: string; url: string }> }
  | { type: "handoff"; text: string; url: string; label: string };

// ===== BAGIAN 4: A chat reply =====
export const KINDS = ["flow", "answer", "not_found", "out_of_scope", "small_talk", "emergency", "handoff", "rate_limited", "error"] as const;
export type ReplyKind = (typeof KINDS)[number];

export interface ChatReply {
  kind: ReplyKind;
  lang: Lang;
  blocks: Block[];
  intake: Intake;
  /** Booking steps left (0 when no booking is in progress), for the "finish your booking" reminder. */
  left: number;
}

// ===== BAGIAN 5: Conversation history (kept in the browser) =====
export interface Turn {
  role: "user" | "assistant";
  text: string;
}
export const MAX_MESSAGE = 500;
export const MAX_HISTORY = 8;
const turnSchema = z.object({ role: z.enum(["user", "assistant"]), text: z.string().max(1500) }).strict();

// ===== BAGIAN 6: Checking a chat request =====
export const chatRequestSchema = z
  .object({
    sessionId: z.string().uuid(),
    lang: z.enum(LANGS).optional(),
    message: z.string().trim().min(1).max(MAX_MESSAGE).optional(),
    action: actionSchema.optional(),
    intake: intakeSchema.default({}),
    history: z.array(turnSchema).max(MAX_HISTORY).default([]),
  })
  .strict()
  .refine((r) => (r.message === undefined) !== (r.action === undefined), "send either a message or an action");
export type ChatRequest = z.infer<typeof chatRequestSchema>;

// ===== BAGIAN 7: Checking a booking request =====
export const jobRequestSchema = z
  .object({
    sessionId: z.string().uuid(),
    lang: z.enum(LANGS),
    intake: intakeSchema,
    contact: z
      .object({
        name: z.string().trim().min(1).max(80),
        phone: z.string().trim().regex(/^\+?[\d\s()-]{7,20}$/),
        email: z.string().trim().email().max(120).optional().or(z.literal("").transform(() => undefined)),
        preferred: z.enum(["whatsapp", "call"]),
        note: z.string().trim().max(400).optional(),
      })
      .strict(),
    consent: z.literal(true),
    /** Hidden field: people never fill it, simple bots do. */
    website: z.string().max(200).optional(),
  })
  .strict();
export type JobRequest = z.infer<typeof jobRequestSchema>;

export type { Slot, When };
