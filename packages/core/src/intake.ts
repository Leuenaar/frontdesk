/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/intake.ts
 * TUJUAN  : Alur booking langkah demi langkah (masalah, layanan, jumlah
 *           unit, waktu, jam, area, estimasi, kontak). Menentukan langkah
 *           berikutnya, menerapkan tombol yang diklik, dan menyusun blok
 *           yang digambar widget. Tanpa AI: semuanya aturan tetap.
 * BAGIAN  : 1 Urutan langkah  2 Menerapkan aksi  3 Tanggal dan label waktu
 *           4 Selisih harga untuk petunjuk (+S$20)  5 Blok tiap langkah
 *           6 Ringkasan booking  7 Fungsi utama render
 * KALAU DIMINTA MENGUBAH
 *   - Urutan langkah booking: BAGIAN 1 (stepsFor)
 *   - Batas tanggal yang boleh dipilih (60 hari): BAGIAN 3 (MAX_DAYS_AHEAD)
 *   - Tampilan pilihan tiap langkah: BAGIAN 5
 * ========================================================================== */
import type { Action, Block, Choice, Field, Intake } from "./contract";
import { addDays, dayOfDate, localTime } from "./hours";
import { estimate, formatMoney, priceTag, type PriceSelection, type Timing } from "./pricing";
import type { Service, Slot, Tenant, When } from "./schema";
import { pick, type Lang } from "./text";
import { t, type UiKey } from "./ui";

// ===== BAGIAN 1: Step order =====
export type Step = "issue" | "service" | "qty" | "when" | "weekend" | "date" | "slot" | "area" | "estimate" | "contact" | "done";
const FIELD_ORDER: Field[] = ["issue", "service", "qty", "when", "date", "slot", "area"];

const serviceOf = (tenant: Tenant, id?: string) => tenant.services.find((s) => s.id === id);
const needsQty = (service?: Service) => service?.pricing.type === "per_unit";

/** The steps this booking goes through, in order (used for the progress bar). */
export function stepsFor(tenant: Tenant, s: Intake): Step[] {
  const steps: Step[] = [];
  if (s.flow === "problem" || s.issue) steps.push("issue");
  steps.push("service");
  const service = serviceOf(tenant, s.service);
  // Before a service is chosen, count the quantity step if most services need one, so the bar does not jump back.
  const qtyLikely = service ? needsQty(service) : tenant.services.filter(needsQty).length * 2 >= tenant.services.length;
  if (qtyLikely) steps.push("qty");
  steps.push("when", "slot");
  if (tenant.areas.length) steps.push("area");
  steps.push("estimate", "contact");
  return steps;
}

export function currentStep(tenant: Tenant, s: Intake): Step {
  if (s.stage === "done") return "done";
  if (s.stage === "contact") return "contact";
  if (s.flow === "problem" && !s.issue) return "issue";
  const service = serviceOf(tenant, s.service);
  if (!service) return "service";
  if (needsQty(service) && !s.qty) return "qty";
  if (!s.when) return "when";
  if (s.when === "weekend" && !s.date) return "weekend";
  if (s.when === "date" && !s.date) return "date";
  if (!s.slot) return "slot";
  if (tenant.areas.length && !s.area) return "area";
  return "estimate";
}

export function isComplete(tenant: Tenant, s: Intake): boolean {
  const step = currentStep(tenant, s);
  return step === "estimate" || step === "contact" || step === "done";
}

// ===== BAGIAN 2: Applying a tapped button =====
export class IntakeError extends Error {}

function clearFrom(s: Intake, field: Field): Intake {
  const next: Intake = { ...s, stage: "collect" };
  for (const f of FIELD_ORDER.slice(FIELD_ORDER.indexOf(field))) delete next[f];
  return next;
}

export function applyAction(tenant: Tenant, s: Intake, action: Action, now: Date = new Date()): Intake {
  const today = localTime(now, tenant.locale.timezone).date;
  switch (action.type) {
    case "restart":
      return {};
    case "start":
      return action.flow === "question" ? { ...s, flow: s.flow ?? "question" } : { flow: action.flow, stage: "collect" };
    case "human":
      return s;
    case "clear":
      return clearFrom(s, action.field);
    case "back": {
      if (s.stage === "contact") return { ...s, stage: "collect" };
      const filled = FIELD_ORDER.filter((f) => s[f] !== undefined);
      const last = filled[filled.length - 1];
      if (!last) return { ...s, flow: undefined };
      // when + date are one question for the visitor: going back from slot clears both.
      if (last === "date" && (s.when === "asap" || s.when === "tomorrow")) return clearFrom(s, "when");
      return clearFrom(s, last);
    }
    case "edit":
      return { ...s, stage: "collect" };
    case "book":
      if (!isComplete(tenant, s)) throw new IntakeError("the booking is not complete yet");
      return { ...s, stage: "contact" };
    case "set":
      return setField(tenant, s, action.field, action.value, today);
  }
}

/** Only answers that depend on the changed one are cleared: a new service keeps the chosen day and area. */
function clearDependents(s: Intake, field: Field): Intake {
  const next: Intake = { ...s, stage: "collect" };
  if (field === "issue") delete next.service;
  if (field === "when") delete next.date;
  return next;
}

function setField(tenant: Tenant, s: Intake, field: Field, value: string | number, today: string): Intake {
  const base = clearDependents(s, field);
  switch (field) {
    case "issue": {
      const issue = tenant.issues.find((i) => i.id === value);
      if (!issue) throw new IntakeError(`unknown problem "${value}"`);
      const next: Intake = { ...base, flow: base.flow ?? "problem", issue: issue.id };
      // Only one service fixes it: choose it for the visitor and skip a step.
      if (issue.recommend.length === 1) next.service = issue.recommend[0];
      return next;
    }
    case "service": {
      const service = serviceOf(tenant, String(value));
      if (!service) throw new IntakeError(`unknown service "${value}"`);
      const next: Intake = { ...base, flow: base.flow ?? "book", service: service.id };
      // A quantity given earlier is kept only if it fits the new service.
      if (next.qty !== undefined && (!needsQty(service) || next.qty > (service.quantity?.max ?? 1))) delete next.qty;
      return next;
    }
    case "qty": {
      // Before a service is chosen, a quantity from a typed message is kept and checked once the service is known.
      const service = serviceOf(tenant, s.service);
      const max = service ? (service.quantity?.max ?? 1) : 10000;
      const qty = Number(value);
      if (!Number.isInteger(qty) || qty < 1 || qty > max) throw new IntakeError(`quantity must be 1 to ${max}`);
      return { ...base, qty };
    }
    case "when": {
      const when = String(value) as When;
      if (when === "asap") return { ...base, when, date: today };
      if (when === "tomorrow") return { ...base, when, date: addDays(today, 1) };
      if (when === "this_week" || when === "weekend" || when === "date") return { ...base, when };
      throw new IntakeError(`unknown time "${value}"`);
    }
    case "date": {
      const date = String(value);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today || date > addDays(today, MAX_DAYS_AHEAD)) {
        throw new IntakeError("pick a date from today up to two months ahead");
      }
      // A date keeps an earlier "weekend" choice; otherwise it becomes a picked date.
      return { ...base, when: s.when === "weekend" ? "weekend" : "date", date };
    }
    case "slot": {
      if (!["morning", "afternoon", "evening"].includes(String(value))) throw new IntakeError(`unknown slot "${value}"`);
      return { ...base, slot: String(value) as Slot };
    }
    case "area": {
      if (!tenant.areas.some((a) => a.id === value)) throw new IntakeError(`unknown area "${value}"`);
      return { ...base, area: String(value) };
    }
  }
}

// ===== BAGIAN 3: Dates and time labels =====
export const MAX_DAYS_AHEAD = 60;

const LOCALE: Record<Lang, string> = { en: "en-SG", zh: "zh-SG", ms: "ms-SG", ta: "ta-SG", id: "id-ID" };

export function dateLabel(date: string, lang: Lang): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(LOCALE[lang], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(Date.UTC(y!, m! - 1, d!)),
  );
}

function nextWeekendDates(today: string): { sat: string; sun: string } {
  const day = dayOfDate(today);
  const toSat = (6 - day + 7) % 7;
  const sat = addDays(today, toSat);
  // On a Sunday, "this weekend" means today (Sunday) and the coming Saturday.
  const sun = day === 0 ? today : addDays(sat, 1);
  return { sat, sun };
}

export function timingLabel(s: Intake, lang: Lang): string {
  const slot = s.slot ? `${t(lang, `slot_${s.slot}` as UiKey)} (${t(lang, `slot_${s.slot}_hint` as UiKey)})` : "";
  const day = s.when === "this_week" ? t(lang, "when_this_week") : s.date ? dateLabel(s.date, lang) : "";
  return [day, slot].filter(Boolean).join(", ");
}

// ===== BAGIAN 4: Price difference hints ("+S$20") =====
function selectionOf(tenant: Tenant, s: Intake): PriceSelection | undefined {
  const service = serviceOf(tenant, s.service);
  if (!service) return undefined;
  const timing: Timing | undefined = s.when ? { when: s.when, ...(s.date ? { date: s.date } : {}), ...(s.slot ? { slot: s.slot } : {}) } : undefined;
  return { serviceId: service.id, qty: s.qty ?? 1, ...(timing ? { timing } : {}), ...(s.area ? { areaId: s.area } : {}) };
}

/** "+S$20" when choosing this option costs more than the neutral choice, "" otherwise. Before tax, so it matches the surcharge line. */
function diffHint(tenant: Tenant, candidate: Intake, neutral: Intake, lang: Lang): string {
  const a = selectionOf(tenant, candidate);
  const b = selectionOf(tenant, neutral);
  if (!a || !b) return "";
  const diff = estimate(tenant, a, lang).subtotal - estimate(tenant, b, lang).subtotal;
  if (diff === 0) return "";
  return `${diff > 0 ? "+" : "-"}${formatMoney(Math.abs(diff), tenant.locale.currencySymbol)}`;
}

// ===== BAGIAN 5: Blocks for each step =====
const choice = (label: string, action: Action, extra: Partial<Choice> = {}): Choice => ({ label, action, ...extra });

/** The steps the visitor sees counted: day and time are one step, and the estimate is a result, not a step. */
function progressSteps(tenant: Tenant, s: Intake): Step[] {
  return stepsFor(tenant, s).filter((x) => x !== "slot" && x !== "estimate");
}

function progressKey(step: Step): Step {
  return step === "weekend" || step === "date" || step === "slot" ? "when" : step === "estimate" ? "contact" : step;
}

function progressBlock(tenant: Tenant, s: Intake, step: Step, lang: Lang): Block {
  const steps = progressSteps(tenant, s);
  const key = progressKey(step);
  const index = Math.max(0, steps.indexOf(key));
  // The bar starts a little filled (the visitor already started), the text stays exact.
  const fill = Math.min(1, (index + 0.5) / steps.length);
  return { type: "progress", n: index + 1, total: steps.length, label: t(lang, "progress", { n: index + 1, total: steps.length }), fill };
}

function issueBlocks(tenant: Tenant, lang: Lang): Block[] {
  return [
    { type: "text", text: t(lang, "q_issue") },
    {
      type: "choices",
      layout: "grid",
      options: [
        ...tenant.issues.map((i) => choice(pick(i.label, lang), { type: "set", field: "issue", value: i.id }, i.urgent ? { tone: "primary" } : {})),
        choice(t(lang, "issue_other"), { type: "start", flow: "question" }, { tone: "quiet" }),
      ],
    },
  ];
}

function serviceBlocks(tenant: Tenant, s: Intake, lang: Lang): Block[] {
  const issue = tenant.issues.find((i) => i.id === s.issue);
  const list = issue ? issue.recommend.map((id) => serviceOf(tenant, id)!).filter(Boolean) : tenant.services;
  const blocks: Block[] = [];
  if (issue) {
    blocks.push({ type: "text", text: `${t(lang, "likely")}: ${pick(issue.likely, lang)}`, tone: "note" });
    blocks.push({ type: "text", text: t(lang, "q_service_for_issue") });
  } else {
    blocks.push({ type: "text", text: t(lang, "q_service") });
  }
  blocks.push({
    type: "choices",
    layout: "list",
    options: list.map((svc, i) =>
      choice(pick(svc.name, lang), { type: "set", field: "service", value: svc.id }, {
        hint: pick(svc.description, lang),
        price: priceTag(tenant, svc, lang),
        ...(issue && i === 0 ? { badge: t(lang, "badge_recommended") } : !issue && svc.popular ? { badge: t(lang, "badge_popular") } : {}),
      }),
    ),
  });
  return blocks;
}

function whenBlocks(tenant: Tenant, s: Intake, lang: Lang, today: string): Block[] {
  const weekday = nextWeekday(today);
  const neutral: Intake = { ...s, when: "this_week" };
  const option = (when: When, extra: Intake = {}) => {
    const candidate: Intake = { ...s, when, ...extra };
    const hint = diffHint(tenant, candidate, neutral, lang);
    return choice(t(lang, `when_${when}` as UiKey), { type: "set", field: "when", value: when }, hint ? { hint } : {});
  };
  const { sat } = nextWeekendDates(today);
  return [
    { type: "text", text: t(lang, "q_when") },
    {
      type: "choices",
      layout: "pills",
      options: [
        option("asap", { date: today }),
        option("tomorrow", { date: addDays(today, 1) }),
        option("this_week", { date: weekday }),
        option("weekend", { date: sat }),
        option("date"),
      ],
    },
  ];
}

function nextWeekday(today: string): string {
  let d = today;
  for (let i = 0; i < 7; i++) {
    const day = dayOfDate(d);
    if (day >= 1 && day <= 5) return d;
    d = addDays(d, 1);
  }
  return today;
}

function weekendBlocks(tenant: Tenant, s: Intake, lang: Lang, today: string): Block[] {
  const { sat, sun } = nextWeekendDates(today);
  const neutral: Intake = { ...s, when: "this_week", date: undefined };
  const option = (date: string) => {
    const hint = diffHint(tenant, { ...s, date }, neutral, lang);
    return choice(dateLabel(date, lang), { type: "set", field: "date", value: date }, hint ? { hint } : {});
  };
  const dates = [sat, sun].sort();
  return [{ type: "text", text: t(lang, "q_weekend") }, { type: "choices", layout: "pills", options: dates.map(option) }];
}

function slotBlocks(tenant: Tenant, s: Intake, lang: Lang): Block[] {
  const neutral: Intake = { ...s, slot: "morning" };
  const slots: Slot[] = ["morning", "afternoon", "evening"];
  return [
    { type: "text", text: t(lang, "q_slot") },
    {
      type: "choices",
      layout: "pills",
      options: slots.map((slot) => {
        const surcharge = diffHint(tenant, { ...s, slot }, neutral, lang);
        const hint = [t(lang, `slot_${slot}_hint` as UiKey), surcharge].filter(Boolean).join(" · ");
        return choice(t(lang, `slot_${slot}` as UiKey), { type: "set", field: "slot", value: slot }, { hint });
      }),
    },
  ];
}

function areaBlocks(tenant: Tenant, s: Intake, lang: Lang): Block[] {
  const neutral: Intake = { ...s, area: tenant.areas[0]!.id };
  return [
    { type: "text", text: tenant.areaQuestion ? pick(tenant.areaQuestion, lang) : t(lang, "q_area") },
    {
      type: "choices",
      layout: "pills",
      options: tenant.areas.map((a) => {
        const hint = diffHint(tenant, { ...s, area: a.id }, neutral, lang);
        return choice(pick(a.label, lang), { type: "set", field: "area", value: a.id }, hint ? { hint } : {});
      }),
    },
  ];
}

// ===== BAGIAN 6: Booking summary =====
export function summaryRows(tenant: Tenant, s: Intake, lang: Lang): Array<{ label: string; value: string }> {
  const service = serviceOf(tenant, s.service);
  const rows: Array<{ label: string; value: string }> = [];
  const issue = tenant.issues.find((i) => i.id === s.issue);
  if (issue) rows.push({ label: t(lang, "est_summary_problem"), value: pick(issue.label, lang) });
  if (service) {
    const qty = needsQty(service) && s.qty && service.quantity ? ` × ${s.qty} ${pick(service.quantity.unit, lang)}` : "";
    rows.push({ label: t(lang, "est_summary_service"), value: `${pick(service.name, lang)}${qty}` });
  }
  const when = timingLabel(s, lang);
  if (when) rows.push({ label: t(lang, "est_summary_when"), value: when });
  const area = tenant.areas.find((a) => a.id === s.area);
  if (area) rows.push({ label: t(lang, "est_summary_where"), value: pick(area.label, lang) });
  return rows;
}

export function estimateFor(tenant: Tenant, s: Intake, lang: Lang) {
  const sel = selectionOf(tenant, s);
  return sel ? estimate(tenant, sel, lang) : undefined;
}

function estimateBlock(tenant: Tenant, s: Intake, lang: Lang): Block {
  const est = estimateFor(tenant, s, lang)!;
  const money = (c: number) => formatMoney(c, est.symbol);
  const rate = est.tax ? Math.round(est.tax.rate * 1000) / 10 : 0;
  return {
    type: "estimate",
    title: t(lang, "est_title"),
    estimate: est,
    formatted: {
      lines: est.lines.map((l) => ({ label: l.label, ...(l.detail ? { detail: l.detail } : {}), amount: money(l.amount) })),
      subtotal: money(est.subtotal),
      ...(est.tax
        ? { tax: money(est.tax.amount), taxLabel: t(lang, est.tax.included ? "est_tax_included" : "est_tax", { tax: est.tax.label, rate }) }
        : {}),
      total: est.total === 0 ? t(lang, "free") : `${est.kind === "exact" ? "" : `${t(lang, "est_from")} `}${money(est.total)}`,
      totalLabel: t(lang, "est_total"),
    },
    summary: summaryRows(tenant, s, lang),
    calcNote: t(lang, "est_calc", { business: tenant.name }),
    actions: [
      choice(t(lang, "est_book"), { type: "book" }, { tone: "primary" }),
      choice(t(lang, "est_change"), { type: "back" }, { tone: "quiet" }),
    ],
  };
}

// ===== BAGIAN 7: Main render =====
export interface Rendered {
  step: Step;
  blocks: Block[];
}

export function renderIntake(tenant: Tenant, s: Intake, lang: Lang, now: Date = new Date()): Rendered {
  const today = localTime(now, tenant.locale.timezone).date;
  const step = currentStep(tenant, s);
  const withProgress = (blocks: Block[]) => [progressBlock(tenant, s, step, lang), ...blocks];
  switch (step) {
    case "issue":
      return { step, blocks: withProgress(issueBlocks(tenant, lang)) };
    case "service":
      return { step, blocks: withProgress(serviceBlocks(tenant, s, lang)) };
    case "qty": {
      const q = serviceOf(tenant, s.service)!.quantity!;
      return {
        step,
        blocks: withProgress([
          {
            type: "qty",
            question: pick(q.question, lang),
            unit: pick(q.unit, lang),
            presets: q.presets.filter((p) => p <= q.max),
            max: q.max,
            moreLabel: t(lang, "qty_more"),
            customLabel: t(lang, "qty_custom"),
          },
        ]),
      };
    }
    case "when":
      return { step, blocks: withProgress(whenBlocks(tenant, s, lang, today)) };
    case "weekend":
      return { step, blocks: withProgress(weekendBlocks(tenant, s, lang, today)) };
    case "date":
      return { step, blocks: withProgress([{ type: "date", label: t(lang, "when_date"), min: today, max: addDays(today, MAX_DAYS_AHEAD) }]) };
    case "slot":
      return { step, blocks: withProgress(slotBlocks(tenant, s, lang)) };
    case "area":
      return { step, blocks: withProgress(areaBlocks(tenant, s, lang)) };
    case "estimate":
      return { step, blocks: withProgress([estimateBlock(tenant, s, lang)]) };
    case "contact":
      return {
        step,
        blocks: withProgress([
          {
            type: "contact",
            title: t(lang, "contact_title"),
            summary: summaryRows(tenant, s, lang).map((r) => r.value).join(" · "),
            phonePrefix: tenant.locale.phonePrefix,
            consent: t(lang, "consent", { business: tenant.name, period: tenant.retentionDays === 1 ? t(lang, "days_one") : t(lang, "days_many", { n: tenant.retentionDays }) }),
          },
        ]),
      };
    case "done":
      return { step, blocks: [] };
  }
}

/** How many steps are left, for the "finish your booking" reminder on the launcher. */
export function stepsLeft(tenant: Tenant, s: Intake): number {
  if (!s.flow || s.flow === "question" || s.stage === "done") return 0;
  const steps = progressSteps(tenant, s);
  const key = progressKey(currentStep(tenant, s));
  return Math.max(0, steps.length - steps.indexOf(key));
}

/** Drops anything in a browser-held booking that no longer fits the config (a removed service, a past date). */
export function sanitizeIntake(tenant: Tenant, s: Intake, now: Date = new Date()): Intake {
  const today = localTime(now, tenant.locale.timezone).date;
  let out: Intake = { ...s };
  if (out.issue && !tenant.issues.some((i) => i.id === out.issue)) out = clearFrom(out, "issue");
  if (out.service && !serviceOf(tenant, out.service)) out = clearFrom(out, "service");
  const service = serviceOf(tenant, out.service);
  if (out.qty !== undefined && service && (!needsQty(service) || out.qty > (service.quantity?.max ?? 1))) delete out.qty;
  if (out.date && (out.date < today || out.date > addDays(today, MAX_DAYS_AHEAD))) out = clearFrom(out, "when");
  if (out.area && !tenant.areas.some((a) => a.id === out.area)) out = clearFrom(out, "area");
  if ((out.stage === "contact" || out.stage === "done") && !isComplete(tenant, { ...out, stage: "collect" })) out.stage = "collect";
  if (s.stage && out.stage === undefined) out.stage = s.stage;
  return out;
}
