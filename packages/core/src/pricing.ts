/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/pricing.ts
 * TUJUAN  : Mesin harga. Menghitung estimasi dari daftar harga bisnis
 *           (per unit, harga tetap, harga mulai, biaya kunjungan) plus
 *           biaya tambahan (akhir pekan, malam, area) dan pajak. Semua
 *           angka dihitung KODE dalam sen (bilangan bulat), AI tidak
 *           pernah menghitung harga.
 * BAGIAN  : 1 Bentuk input dan hasil  2 Format uang  3 Harga dasar layanan
 *           4 Biaya tambahan yang berlaku  5 Pajak dan total  6 Fungsi utama
 * KALAU DIMINTA MENGUBAH
 *   - Harga dan biaya tambahan: di tenants/<slug>/tenant.json, bukan di sini
 *   - Cara pembulatan: BAGIAN 2 (toCents)
 *   - Urutan hitung (diskon persen dihitung dari harga dasar): BAGIAN 4
 * ========================================================================== */
import { dayOfDate } from "./hours";
import type { Modifier, Service, Slot, Tenant, When } from "./schema";
import { pick, type Lang } from "./text";
import { t } from "./ui";

// ===== BAGIAN 1: Input and result =====
export interface Timing {
  when: When;
  /** YYYY-MM-DD in the business's time zone. Known for asap, tomorrow, weekend and date. */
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
  /** In cents. Negative for a discount. */
  amount: number;
  kind: "base" | "minimum" | "modifier";
}

export interface Estimate {
  /** exact = a full price; from = a starting price; inspection = only the visit fee is known. */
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
  /** "About 2 h on site", when the business gave a duration. */
  duration?: string;
  note: string;
}

// ===== BAGIAN 2: Money =====
export const toCents = (amount: number) => Math.round(amount * 100);

/** S$1,234.50 or S$50 (no ".00" for whole amounts). */
export function formatMoney(cents: number, symbol: string): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString("en-US");
  const rest = abs % 100;
  return `${negative ? "-" : ""}${symbol}${whole}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

export function formatDuration(mins: number, lang: Lang): string {
  if (mins < 60) return t(lang, "minutes_short", { m: mins });
  const hours = Math.round((mins / 60) * 2) / 2; // nearest half hour
  return t(lang, "hours_short", { h: Number.isInteger(hours) ? hours : hours.toFixed(1) });
}

// ===== BAGIAN 3: The service's own price =====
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

// ===== BAGIAN 4: Which surcharges apply =====
export function modifierApplies(m: Modifier, sel: PriceSelection): boolean {
  const w = m.when;
  if (w.services && !w.services.includes(sel.serviceId)) return false;
  if (w.areas && (!sel.areaId || !w.areas.includes(sel.areaId))) return false;
  if (w.unitsBelow !== undefined && !(sel.qty < w.unitsBelow)) return false;
  if (w.timing && (!sel.timing || !w.timing.includes(sel.timing.when))) return false;
  if (w.slots && (!sel.timing?.slot || !w.slots.includes(sel.timing.slot))) return false;
  if (w.days) {
    // "A weekday this week" has no fixed day: day-based surcharges (weekends) do not apply to it.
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

// ===== BAGIAN 5: Tax and total =====
function taxOf(tenant: Tenant, subtotal: number): Estimate["tax"] {
  const { label, rate, included } = tenant.tax;
  if (rate === 0) return null;
  // Included: the amount already inside the price. Not included: added on top.
  const amount = included ? subtotal - Math.round(subtotal / (1 + rate)) : Math.round(subtotal * rate);
  return { label, rate, amount, included };
}

// ===== BAGIAN 6: Main function =====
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

/** "From S$50" for a service card (cheapest tier, before surcharges and tax). */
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
