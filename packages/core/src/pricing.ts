import { dayOfDate } from "./hours";
import type { Modifier, Service, Slot, Tenant, When } from "./schema";
import { pick, type Lang } from "./text";
import { t } from "./ui";

export interface Timing {
  when: When;
  date?: string;
  slot?: Slot;
}

export interface PriceSelection {
  serviceId: string;
  qty: number;
  timing?: Timing;
  areaId?: string;
}

export interface EstimateLine {
  label: string;
  detail?: string;
  amount: number;
  kind: "base" | "minimum" | "modifier";
}

export interface Estimate {
  kind: "exact" | "from" | "inspection";
  serviceId: string;
  serviceName: string;
  qty: number;
  currency: string;
  symbol: string;
  lines: EstimateLine[];
  subtotal: number;
  tax: { label: string; rate: number; amount: number; included: boolean } | null;
  total: number;
  duration?: string;
  note: string;
}

export const toCents = (amount: number) => Math.round(amount * 100);

export function formatMoney(cents: number, symbol: string): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString("en-US");
  const rest = abs % 100;
  return `${negative ? "-" : ""}${symbol}${whole}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

export function formatDuration(mins: number, lang: Lang): string {
  if (mins < 60) return t(lang, "minutes_short", { m: mins });
  const hours = Math.round((mins / 60) * 2) / 2;
  return t(lang, "hours_short", { h: Number.isInteger(hours) ? hours : hours.toFixed(1) });
}

function unitPrice(service: Service, qty: number): number {
  if (service.pricing.type !== "per_unit") return 0;
  let price = service.pricing.tiers[0]!.price;
  for (const tier of service.pricing.tiers) if (qty >= tier.from) price = tier.price;
  return toCents(price);
}

function baseLines(service: Service, qty: number, symbol: string, lang: Lang): EstimateLine[] {
  const name = pick(service.name, lang);
  const p = service.pricing;
  switch (p.type) {
    case "per_unit": {
      const each = unitPrice(service, qty);
      const lines: EstimateLine[] = [
        { label: name, detail: t(lang, "est_qty", { qty, price: formatMoney(each, symbol) }), amount: each * qty, kind: "base" },
      ];
      const min = p.minCharge !== undefined ? toCents(p.minCharge) : 0;
      if (each * qty < min) lines.push({ label: t(lang, "est_min_charge"), amount: min - each * qty, kind: "minimum" });
      return lines;
    }
    case "fixed":
      return [{ label: name, amount: toCents(p.price), kind: "base" }];
    case "from":
      return [{ label: name, detail: t(lang, "est_from"), amount: toCents(p.price), kind: "base" }];
    case "inspection":
      return [{ label: name, amount: toCents(p.fee), kind: "base" }];
  }
}

export function modifierApplies(m: Modifier, sel: PriceSelection): boolean {
  const w = m.when;
  if (w.services && !w.services.includes(sel.serviceId)) return false;
  if (w.areas && (!sel.areaId || !w.areas.includes(sel.areaId))) return false;
  if (w.unitsBelow !== undefined && !(sel.qty < w.unitsBelow)) return false;
  if (w.timing && (!sel.timing || !w.timing.includes(sel.timing.when))) return false;
  if (w.slots && (!sel.timing?.slot || !w.slots.includes(sel.timing.slot))) return false;
  if (w.days) {
    if (!sel.timing?.date) return false;
    if (!w.days.includes(dayOfDate(sel.timing.date))) return false;
  }
  return true;
}

function modifierLine(m: Modifier, baseCents: number, qty: number, lang: Lang): EstimateLine {
  const amount =
    m.kind === "flat" ? toCents(m.amount) : m.kind === "per_unit" ? toCents(m.amount) * qty : Math.round((baseCents * m.amount) / 100);
  return { label: pick(m.label, lang), amount, kind: "modifier" };
}

function taxOf(tenant: Tenant, subtotal: number): Estimate["tax"] {
  const { label, rate, included } = tenant.tax;
  if (rate === 0) return null;
  const amount = included ? subtotal - Math.round(subtotal / (1 + rate)) : Math.round(subtotal * rate);
  return { label, rate, amount, included };
}

export class PricingError extends Error {}

export function estimate(tenant: Tenant, sel: PriceSelection, lang: Lang): Estimate {
  const service = tenant.services.find((s) => s.id === sel.serviceId);
  if (!service) throw new PricingError(`unknown service "${sel.serviceId}"`);
  const max = service.quantity?.max ?? 1;
  const qty = service.pricing.type === "per_unit" ? Math.min(Math.max(1, Math.floor(sel.qty)), max) : 1;
  const selection = { ...sel, qty };
  const symbol = tenant.locale.currencySymbol;

  const lines = baseLines(service, qty, symbol, lang);
  const baseCents = lines.reduce((sum, l) => sum + l.amount, 0);
  for (const m of tenant.modifiers) if (modifierApplies(m, selection)) lines.push(modifierLine(m, baseCents, qty, lang));

  const subtotal = Math.max(0, lines.reduce((sum, l) => sum + l.amount, 0));
  const tax = taxOf(tenant, subtotal);
  const total = tax && !tax.included ? subtotal + tax.amount : subtotal;
  const kind = service.pricing.type === "from" ? "from" : service.pricing.type === "inspection" ? "inspection" : "exact";
  const note =
    service.pricing.type === "from" || service.pricing.type === "inspection"
      ? `${pick(service.pricing.note, lang)} ${t(lang, kind === "from" ? "est_note_from" : "est_note_inspection")}`
      : t(lang, "est_note_exact");
  const duration = service.durationMins
    ? t(lang, "est_duration", { time: formatDuration(service.pricing.type === "per_unit" ? service.durationMins * qty : service.durationMins, lang) })
    : undefined;

  return {
    kind,
    serviceId: service.id,
    serviceName: pick(service.name, lang),
    qty,
    currency: tenant.locale.currency,
    symbol,
    lines,
    subtotal,
    tax,
    total,
    ...(duration ? { duration } : {}),
    note,
  };
}

export function priceTag(tenant: Tenant, service: Service, lang: Lang): string {
  const symbol = tenant.locale.currencySymbol;
  const p = service.pricing;
  const cents =
    p.type === "per_unit" ? Math.min(...p.tiers.map((x) => toCents(x.price))) : toCents(p.type === "inspection" ? p.fee : p.price);
  const unit = p.type === "per_unit" && service.quantity ? ` / ${pick(service.quantity.per ?? service.quantity.unit, lang)}` : "";
  if (cents === 0) return t(lang, "free");
  if (p.type === "inspection") return t(lang, "price_visit", { price: formatMoney(cents, symbol) });
  const prefix = p.type === "fixed" ? "" : `${t(lang, "est_from")} `;
  return `${prefix}${formatMoney(cents, symbol)}${unit}`;
}
