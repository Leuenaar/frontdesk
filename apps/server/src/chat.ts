/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/chat.ts
 * TUJUAN  : Otak percabangan satu pesan. Tombol yang diklik diproses KODE
 *           (tanpa AI, gratis, instan). Teks bebas: cek darurat dulu, lalu
 *           AI memahami maksudnya, lalu kode memutuskan: lanjut booking,
 *           jawab dari halaman bisnis, serahkan ke WhatsApp, atau tolak
 *           sopan. Aturan intinya: AI memahami, KODE memutuskan.
 * BAGIAN  : 1 Dependensi  2 Bantuan kecil (pilihan awal, WhatsApp)
 *           3 Tombol (aksi)  4 Darurat  5 Pesan teks  6 Jawaban dari
 *           halaman  7 Fungsi utama
 * KALAU DIMINTA MENGUBAH
 *   - Pilihan di layar sambutan: BAGIAN 2 (startChoices)
 *   - Apa yang terjadi per maksud (intent): BAGIAN 5
 *   - Jumlah sumber yang ditampilkan (3): BAGIAN 6
 * ========================================================================== */
import {
  IntakeError,
  applyAction,
  customerWhatsappText,
  emergencyBlock,
  isLang,
  matchEmergency,
  pick,
  questionWhatsappText,
  renderIntake,
  sanitizeIntake,
  stepsLeft,
  summaryRows,
  t,
  whatsappUrl,
  type Action,
  type Block,
  type ChatReply,
  type ChatRequest,
  type Choice,
  type Emergency,
  type Intake,
  type Lang,
  type ReplyKind,
  type Tenant,
} from "@frontdesk/core";
import type { Brain, Slots, Understanding } from "./ai/brain";
import type { Limiter } from "./limiter";
import type { Store } from "./store/types";
import { maskPersonal } from "./store/types";
import type { LoadedTenant } from "./tenants";

// ===== BAGIAN 1: Dependencies =====
export interface ChatDeps {
  brain: Brain;
  /** Used when the AI brain fails, so the visitor still gets a useful reply. */
  fallbackBrain: Brain;
  store: Store;
  limiter: Limiter;
  now?: () => Date;
  log?: (message: string) => void;
}

// ===== BAGIAN 2: Small helpers =====
/** "left" is filled in by handleChat, which knows the business. */
const reply = (kind: ReplyKind, lang: Lang, blocks: Block[], intake: Intake): ChatReply => ({ kind, lang, blocks, intake, left: 0 });

export function startChoices(tenant: Tenant, lang: Lang): Choice[] {
  return [
    ...(tenant.issues.length ? [{ label: t(lang, "start_problem"), action: { type: "start", flow: "problem" } as Action, tone: "primary" as const }] : []),
    { label: t(lang, "start_price"), action: { type: "start", flow: "price" }, tone: tenant.issues.length ? "default" : "primary" },
    { label: t(lang, "start_question"), action: { type: "start", flow: "question" }, tone: "quiet" },
  ];
}

function handoffBlock(tenant: Tenant, lang: Lang, intake: Intake, question?: string): Block {
  const text = intake.service
    ? customerWhatsappText(tenant, intake, lang)
    : question
      ? questionWhatsappText(tenant, question, lang)
      : t(lang, "wa_hello", { business: tenant.name });
  return { type: "handoff", text: t(lang, "handoff"), url: whatsappUrl(tenant.contact.whatsapp, text), label: t(lang, "handoff_button") };
}

function followUps(tenant: Tenant, lang: Lang, intake: Intake): Block {
  const left = stepsLeft(tenant, intake);
  const options: Choice[] = left
    ? [{ label: t(lang, "continue_booking"), action: { type: "edit" }, tone: "primary" }]
    : [{ label: t(lang, "follow_price"), action: { type: "start", flow: "price" }, tone: "primary" }];
  options.push({ label: t(lang, "follow_human"), action: { type: "human" }, tone: "whatsapp" });
  return { type: "choices", layout: "pills", options };
}

/** "Got it: Chemical wash × 2 units, Tomorrow." from what the visitor's message filled in. */
function understoodText(tenant: Tenant, before: Intake, after: Intake, lang: Lang): string | undefined {
  const rows = summaryRows(tenant, after, lang).filter((r) => !summaryRows(tenant, before, lang).some((b) => b.value === r.value));
  return rows.length ? t(lang, "understood", { summary: rows.map((r) => r.value).join(", ") }) : undefined;
}

// ===== BAGIAN 3: Tapped buttons (no AI) =====
function handleAction(tenant: Tenant, intake: Intake, action: Action, lang: Lang, now: Date): ChatReply {
  if (action.type === "human") return reply("handoff", lang, [handoffBlock(tenant, lang, intake)], intake);
  if (action.type === "start" && action.flow === "question") {
    const text = intake.flow === "problem" && !intake.issue ? t(lang, "issue_other_reply") : t(lang, "ask_prompt");
    return reply("flow", lang, [{ type: "text", text }], applyAction(tenant, intake, action, now));
  }
  let next: Intake;
  const blocks: Block[] = [];
  try {
    next = applyAction(tenant, intake, action, now);
  } catch (e) {
    if (!(e instanceof IntakeError)) throw e;
    next = intake;
  }
  if (action.type === "restart") {
    return reply("flow", lang, [{ type: "text", text: pick(tenant.widget.greeting, lang) }, { type: "choices", layout: "grid", options: startChoices(tenant, lang) }], next);
  }
  // A problem that can be dangerous shows the safety card before anything else.
  if (action.type === "set" && action.field === "issue") {
    const issue = tenant.issues.find((i) => i.id === next.issue);
    const emergency = issue?.emergency ? tenant.emergencies.find((e) => e.id === issue.emergency) : undefined;
    if (emergency) blocks.push(withoutBookAction(emergencyBlock(tenant, emergency, lang)));
  }
  blocks.push(...renderIntake(tenant, next, lang, now).blocks);
  return reply("flow", lang, blocks, next);
}

/** Inside the booking flow the safety card does not need its own "book" button. */
function withoutBookAction(block: Block): Block {
  if (block.type !== "emergency") return block;
  const { action: _drop, ...rest } = block;
  return rest;
}

// ===== BAGIAN 4: Emergencies =====
function quickLang(message: string, fallback: Lang): Lang {
  if (/[㐀-鿿]/.test(message)) return "zh";
  if (/[஀-௿]/.test(message)) return "ta";
  return fallback;
}

function emergencyReply(tenant: Tenant, e: Emergency | undefined, lang: Lang, intake: Intake): ChatReply {
  const blocks: Block[] = [];
  if (e) blocks.push(emergencyBlock(tenant, e, lang));
  blocks.push(handoffBlock(tenant, lang, intake));
  return reply("emergency", lang, blocks, intake);
}

// ===== BAGIAN 5: Typed messages =====
async function handleMessage(deps: ChatDeps, loaded: LoadedTenant, req: ChatRequest, intake: Intake, uiLang: Lang, now: Date): Promise<ChatReply> {
  const { tenant } = loaded;
  const message = req.message!;

  let u: Understanding;
  try {
    u = await deps.brain.understand({ tenant, message, history: req.history, intake, uiLang });
  } catch (e) {
    deps.log?.(`understand failed for ${tenant.slug}: ${e instanceof Error ? e.message : String(e)}`);
    u = await deps.fallbackBrain.understand({ tenant, message, history: req.history, intake, uiLang });
  }
  const lang: Lang = isLang(u.lang) ? u.lang : uiLang;

  switch (u.intent) {
    case "emergency": {
      const fromIssue = tenant.issues.find((i) => i.id === u.slots.issue)?.emergency;
      const e = tenant.emergencies.find((x) => x.id === fromIssue) ?? tenant.emergencies[0];
      return emergencyReply(tenant, e, lang, intake);
    }
    case "human":
      return reply("handoff", lang, [handoffBlock(tenant, lang, intake, message)], intake);
    case "small_talk":
      return reply("small_talk", lang, [{ type: "text", text: t(lang, "small_talk", { business: tenant.name }) }, { type: "choices", layout: "grid", options: startChoices(tenant, lang) }], intake);
    case "out_of_scope":
      void logUnanswered(deps, tenant, message, "out_of_scope", u.lang);
      return reply("out_of_scope", lang, [{ type: "text", text: t(lang, "out_of_scope", { business: tenant.name }) }, { type: "choices", layout: "grid", options: startChoices(tenant, lang) }], intake);
    case "price":
    case "book":
    case "problem":
      return bookingFromMessage(tenant, intake, u, lang, now);
    case "question":
      return answerQuestion(deps, loaded, req, intake, u, lang);
  }
}

function bookingFromMessage(tenant: Tenant, intake: Intake, u: Understanding, lang: Lang, now: Date): ChatReply {
  const hasSlots = Object.keys(u.slots).length > 0;
  // A new request starts a fresh booking unless the message only adds details to the current one.
  let next: Intake = intake.flow && intake.flow !== "question" && !u.slots.service && !u.slots.issue ? { ...intake, stage: "collect" } : {};
  if (!next.flow) next = applyAction(tenant, {}, { type: "start", flow: u.intent === "problem" || (u.slots.issue && !u.slots.service) ? "problem" : u.intent === "book" ? "book" : "price" }, now);
  const order: Array<keyof Slots> = ["issue", "service", "qty", "when", "slot", "area"];
  for (const field of order) {
    const value = u.slots[field];
    if (value === undefined) continue;
    try {
      next = applyAction(tenant, next, { type: "set", field, value }, now);
    } catch (e) {
      if (!(e instanceof IntakeError)) throw e; // a value that does not fit (too many units) is simply asked again
    }
  }
  const blocks: Block[] = [];
  const got = hasSlots ? understoodText(tenant, intake, next, lang) : undefined;
  if (got) blocks.push({ type: "text", text: got });
  const issue = tenant.issues.find((i) => i.id === next.issue);
  const emergency = issue?.emergency ? tenant.emergencies.find((e) => e.id === issue.emergency) : undefined;
  if (emergency && next.issue !== intake.issue) blocks.push(withoutBookAction(emergencyBlock(tenant, emergency, lang)));
  blocks.push(...renderIntake(tenant, next, lang, now).blocks);
  return reply("flow", lang, blocks, next);
}

// ===== BAGIAN 6: Answers from the business's pages =====
async function answerQuestion(deps: ChatDeps, loaded: LoadedTenant, req: ChatRequest, intake: Intake, u: Understanding, lang: Lang): Promise<ChatReply> {
  const { tenant, knowledge } = loaded;
  const message = req.message!;
  const hits = await knowledge.search([message, u.query]);
  let answer;
  try {
    answer = await deps.brain.answer({ tenant, message, query: u.query, lang: u.lang, hits, history: req.history });
  } catch (e) {
    deps.log?.(`answer failed for ${tenant.slug}: ${e instanceof Error ? e.message : String(e)}`);
    return reply("error", lang, [{ type: "text", text: t(lang, "err_generic") }, handoffBlock(tenant, lang, intake, message)], intake);
  }
  if (!answer.found || !answer.text || !answer.used.length) {
    void logUnanswered(deps, tenant, message, "not_found", u.lang);
    return reply("not_found", lang, [{ type: "text", text: t(lang, "not_found", { business: tenant.name }) }, handoffBlock(tenant, lang, intake, message)], intake);
  }
  const seen = new Set<string>();
  const items = answer.used
    .map((id) => knowledge.byId(id))
    .filter((c): c is NonNullable<typeof c> => !!c && !!c.url)
    .filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true)))
    .slice(0, 3)
    .map((c) => ({ title: c.title, url: c.url }));
  const blocks: Block[] = [{ type: "text", text: answer.text }];
  if (items.length) blocks.push({ type: "sources", label: t(lang, "sources", { business: tenant.name }), items });
  blocks.push(followUps(tenant, lang, intake));
  return reply("answer", lang, blocks, intake);
}

async function logUnanswered(deps: ChatDeps, tenant: Tenant, message: string, reason: "not_found" | "out_of_scope", lang: string): Promise<void> {
  try {
    await deps.store.addUnanswered({ tenant: tenant.slug, createdAt: (deps.now?.() ?? new Date()).toISOString(), question: maskPersonal(message), reason, lang });
  } catch (e) {
    deps.log?.(`could not log an unanswered question for ${tenant.slug}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ===== BAGIAN 7: Main function =====
export async function handleChat(deps: ChatDeps, loaded: LoadedTenant, req: ChatRequest, address: string | undefined): Promise<{ status: number; reply: ChatReply }> {
  const { tenant } = loaded;
  const result = await handleChatInner(deps, loaded, req, address);
  result.reply.left = stepsLeft(tenant, result.reply.intake);
  return result;
}

async function handleChatInner(deps: ChatDeps, loaded: LoadedTenant, req: ChatRequest, address: string | undefined): Promise<{ status: number; reply: ChatReply }> {
  const { tenant } = loaded;
  const now = deps.now?.() ?? new Date();
  const uiLang: Lang = req.lang && tenant.locale.languages.includes(req.lang) ? req.lang : tenant.locale.defaultLang;
  const intake = sanitizeIntake(tenant, req.intake, now);

  if (req.action) {
    const admission = deps.limiter.admit(`${tenant.slug}:${address ?? "unknown"}`, "action");
    if (!admission.ok) return { status: 429, reply: reply("rate_limited", uiLang, [{ type: "text", text: t(uiLang, "err_rate") }, handoffBlock(tenant, uiLang, intake)], intake) };
    return { status: 200, reply: handleAction(tenant, intake, req.action, uiLang, now) };
  }

  // Danger first: matched by fixed phrases, answered by fixed text, never blocked by the limits.
  const danger = matchEmergency(tenant, req.message!);
  if (danger) {
    deps.limiter.admit(`${tenant.slug}:${address ?? "unknown"}`, "emergency");
    return { status: 200, reply: emergencyReply(tenant, danger, quickLang(req.message!, uiLang), intake) };
  }

  const admission = deps.limiter.admit(`${tenant.slug}:${address ?? "unknown"}`, "message");
  if (!admission.ok) {
    return { status: 429, reply: reply("rate_limited", uiLang, [{ type: "text", text: t(uiLang, "err_rate") }, handoffBlock(tenant, uiLang, intake)], intake) };
  }
  try {
    return { status: 200, reply: await handleMessage(deps, loaded, req, intake, uiLang, now) };
  } catch (e) {
    deps.log?.(`chat failed for ${tenant.slug}: ${e instanceof Error ? e.message : String(e)}`);
    return { status: 200, reply: reply("error", uiLang, [{ type: "text", text: t(uiLang, "err_generic") }, handoffBlock(tenant, uiLang, intake)], intake) };
  } finally {
    admission.release();
  }
}
