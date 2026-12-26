/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/core.test.ts
 * TUJUAN  : Uji paket core: config tiga bisnis demo sah, mesin harga
 *           menghitung benar (tier, minimum, biaya tambahan, pajak), alur
 *           booking, deteksi darurat, dan kelengkapan teks 5 bahasa.
 * BAGIAN  : 1 Persiapan  2 Config  3 Harga  4 Alur booking  5 Darurat dan
 *           ringkasan  6 Teks dan jam buka
 * ========================================================================== */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  LANGS,
  applyAction,
  currentStep,
  emergencyBlock,
  estimate,
  formatMoney,
  isOpen,
  makeRef,
  matchEmergency,
  missingKeys,
  nextOpening,
  parseTenant,
  priceTag,
  renderIntake,
  stepsLeft,
  tenantSchema,
  whatsappUrl,
  customerWhatsappText,
  type Intake,
  type Tenant,
} from "./index";

// ===== BAGIAN 1: Setup =====
const load = (slug: string): Tenant => parseTenant(JSON.parse(readFileSync(new URL(`../../../tenants/${slug}/tenant.json`, import.meta.url), "utf8")));
const aircon = load("aircon");
const plumbing = load("plumbing");
const renovation = load("renovation");
// Tuesday 2026-10-27, 10:00 in Singapore (02:00 UTC).
const TUE_10AM = new Date("2026-10-27T02:00:00Z");

// ===== BAGIAN 2: Configs =====
test("the three demo configs are valid", () => {
  for (const t of [aircon, plumbing, renovation]) assert.ok(t.services.length > 0, t.slug);
});

test("a config with an unknown recommended service is rejected", () => {
  const raw = JSON.parse(readFileSync(new URL("../../../tenants/aircon/tenant.json", import.meta.url), "utf8"));
  raw.issues[0].recommend = ["does_not_exist"];
  const result = tenantSchema.safeParse(raw);
  assert.equal(result.success, false);
  assert.match(JSON.stringify(result.error?.issues), /unknown service/);
});

test("a per_unit service without a quantity question is rejected", () => {
  const raw = JSON.parse(readFileSync(new URL("../../../tenants/aircon/tenant.json", import.meta.url), "utf8"));
  delete raw.services[0].quantity;
  assert.equal(tenantSchema.safeParse(raw).success, false);
});

// ===== BAGIAN 3: Prices =====
test("money is formatted without float errors", () => {
  assert.equal(formatMoney(16350, "S$"), "S$163.50");
  assert.equal(formatMoney(5000, "S$"), "S$50");
  assert.equal(formatMoney(123456700, "S$"), "S$1,234,567");
});

test("per-unit tiers: 3 units cost the 3+ price for every unit, plus 9% GST", () => {
  const e = estimate(aircon, { serviceId: "general_servicing", qty: 3, timing: { when: "this_week", slot: "morning" }, areaId: "east" }, "en");
  assert.equal(e.lines[0]!.amount, 12000);
  assert.equal(e.lines[0]!.detail, "3 × S$40");
  assert.equal(e.subtotal, 12000);
  assert.equal(e.tax?.amount, 1080);
  assert.equal(e.total, 13080);
  assert.equal(e.kind, "exact");
});

test("surcharges stack: single unit, Saturday, evening, CBD", () => {
  const e = estimate(aircon, { serviceId: "general_servicing", qty: 1, timing: { when: "weekend", date: "2026-10-31", slot: "evening" }, areaId: "cbd" }, "en");
  const labels = e.lines.map((l) => l.label);
  assert.deepEqual(labels, ["General servicing", "Weekend visit", "Evening slot", "Single-unit call-out fee", "CBD / Sentosa access"]);
  assert.equal(e.subtotal, 5000 + 2000 + 1500 + 2000 + 1000);
  assert.equal(e.total, Math.round(11500 * 1.09));
});

test("a weekday this week never gets the weekend surcharge", () => {
  const e = estimate(aircon, { serviceId: "chemical_wash", qty: 2, timing: { when: "this_week", slot: "morning" }, areaId: "west" }, "en");
  assert.ok(!e.lines.some((l) => l.label === "Weekend visit"));
});

test("included GST is shown, not added", () => {
  const e = estimate(plumbing, { serviceId: "toilet", qty: 1, timing: { when: "this_week", slot: "morning" } }, "en");
  assert.equal(e.total, 28000);
  assert.equal(e.tax?.included, true);
  assert.equal(e.tax?.amount, 28000 - Math.round(28000 / 1.09));
});

test("minimum charge and percent surcharge", () => {
  const e = estimate(renovation, { serviceId: "flooring", qty: 100, timing: { when: "this_week", slot: "morning" }, areaId: "landed" }, "en");
  // 100 sq ft × 5.50 = 550, minimum 1,200 → +650; landed +8% of 1,200 = 96.
  assert.deepEqual(e.lines.map((l) => l.amount), [55000, 65000, 9600]);
});

test("'from' and visit-fee services say so", () => {
  assert.equal(estimate(aircon, { serviceId: "gas_topup", qty: 1 }, "en").kind, "from");
  const visit = estimate(aircon, { serviceId: "repair_check", qty: 1 }, "en");
  assert.equal(visit.kind, "inspection");
  assert.match(visit.note, /waived/);
  assert.equal(priceTag(renovation, renovation.services[0]!, "en"), "Free");
  assert.equal(priceTag(aircon, aircon.services.find((x) => x.id === "repair_check")!, "en"), "Visit fee S$60");
  assert.equal(priceTag(aircon, aircon.services[0]!, "en"), "From S$35 / unit");
});

test("estimates come in the visitor's language", () => {
  const e = estimate(aircon, { serviceId: "general_servicing", qty: 2 }, "zh");
  assert.equal(e.serviceName, "常规保养");
});

// ===== BAGIAN 4: Booking flow =====
test("problem flow: issue, recommended services, quantity, time, slot, area, estimate, contact", () => {
  let s: Intake = {};
  s = applyAction(aircon, s, { type: "start", flow: "problem" }, TUE_10AM);
  assert.equal(currentStep(aircon, s), "issue");
  s = applyAction(aircon, s, { type: "set", field: "issue", value: "leaking" }, TUE_10AM);
  const svc = renderIntake(aircon, s, "en", TUE_10AM);
  assert.equal(svc.step, "service");
  const choices = svc.blocks.find((b) => b.type === "choices");
  assert.ok(choices && choices.type === "choices");
  assert.equal(choices.options[0]!.badge, "Best match");
  assert.equal(choices.options.length, 3);
  s = applyAction(aircon, s, { type: "set", field: "service", value: "chemical_wash" }, TUE_10AM);
  s = applyAction(aircon, s, { type: "set", field: "qty", value: 2 }, TUE_10AM);
  const when = renderIntake(aircon, s, "en", TUE_10AM);
  const pills = when.blocks.find((b) => b.type === "choices");
  assert.ok(pills && pills.type === "choices");
  // The surcharge is shown on the option before it is chosen.
  assert.equal(pills.options.find((o) => o.label === "As soon as possible")?.hint, "+S$30");
  assert.equal(pills.options.find((o) => o.label === "This weekend")?.hint, "+S$20");
  s = applyAction(aircon, s, { type: "set", field: "when", value: "weekend" }, TUE_10AM);
  assert.equal(currentStep(aircon, s), "weekend");
  s = applyAction(aircon, s, { type: "set", field: "date", value: "2026-10-31" }, TUE_10AM);
  assert.equal(s.when, "weekend");
  s = applyAction(aircon, s, { type: "set", field: "slot", value: "afternoon" }, TUE_10AM);
  s = applyAction(aircon, s, { type: "set", field: "area", value: "north" }, TUE_10AM);
  const est = renderIntake(aircon, s, "en", TUE_10AM);
  assert.equal(est.step, "estimate");
  const card = est.blocks.find((b) => b.type === "estimate");
  assert.ok(card && card.type === "estimate");
  assert.equal(card.formatted.total, formatMoney(Math.round((18000 + 2000) * 1.09), "S$"));
  s = applyAction(aircon, s, { type: "book" }, TUE_10AM);
  assert.equal(currentStep(aircon, s), "contact");
  assert.equal(stepsLeft(aircon, s), 1);
});

test("an issue with one fix skips the service question", () => {
  const s = applyAction(aircon, { flow: "problem" }, { type: "set", field: "issue", value: "wont_start" }, TUE_10AM);
  assert.equal(s.service, "repair_check");
  assert.equal(currentStep(aircon, s), "when");
});

test("back clears the last answer; changing an early answer clears the later ones", () => {
  let s: Intake = { flow: "price", service: "general_servicing", qty: 3, when: "tomorrow", date: "2026-10-28", slot: "morning" };
  s = applyAction(aircon, s, { type: "back" }, TUE_10AM);
  assert.equal(s.slot, undefined);
  assert.equal(s.date, "2026-10-28");
  s = applyAction(aircon, s, { type: "back" }, TUE_10AM);
  assert.equal(s.date, undefined, "tomorrow + its date are one answer");
  assert.equal(s.when, undefined);
  // A new service keeps the day and a quantity that still fits; a new problem clears the service.
  s = { flow: "price", service: "general_servicing", qty: 3, when: "this_week", slot: "morning" };
  s = applyAction(aircon, s, { type: "set", field: "service", value: "chemical_wash" }, TUE_10AM);
  assert.equal(s.qty, 3);
  assert.equal(s.when, "this_week");
  s = applyAction(aircon, { ...s, qty: 15 }, { type: "set", field: "service", value: "chemical_overhaul" }, TUE_10AM);
  assert.equal(s.qty, undefined, "15 is more than an overhaul allows");
  s = applyAction(aircon, { flow: "problem", issue: "smell", service: "chemical_wash" }, { type: "set", field: "issue", value: "noisy" }, TUE_10AM);
  assert.equal(s.service, undefined);
});

test("unknown ids, bad quantities and past dates are refused", () => {
  assert.throws(() => applyAction(aircon, {}, { type: "set", field: "service", value: "teleport" }, TUE_10AM));
  assert.throws(() => applyAction(aircon, { service: "general_servicing" }, { type: "set", field: "qty", value: 99 }, TUE_10AM));
  assert.throws(() => applyAction(aircon, { service: "general_servicing", qty: 1, when: "date" }, { type: "set", field: "date", value: "2026-10-01" }, TUE_10AM));
  assert.throws(() => applyAction(aircon, { service: "general_servicing" }, { type: "book" }, TUE_10AM));
});

test("asap means today in Singapore, even late at night UTC", () => {
  // 23:30 UTC on Mon 26 Oct is 07:30 Tue 27 Oct in Singapore.
  const s = applyAction(aircon, { service: "general_servicing", qty: 1 }, { type: "set", field: "when", value: "asap" }, new Date("2026-10-26T23:30:00Z"));
  assert.equal(s.date, "2026-10-27");
});

// ===== BAGIAN 5: Emergencies and summaries =====
test("emergency phrases match whole words in several languages, and not inside other words", () => {
  assert.equal(matchEmergency(aircon, "There are SPARKS coming out of my aircon!")?.id, "electrical");
  assert.equal(matchEmergency(aircon, "冷气有烧焦味")?.id, "electrical");
  assert.equal(matchEmergency(aircon, "ada bau gosong dari AC")?.id, "electrical");
  assert.equal(matchEmergency(aircon, "please come asap, it is leaking"), undefined);
  assert.equal(matchEmergency(aircon, "how much is a chemical wash"), undefined);
  assert.equal(matchEmergency(plumbing, "I can smell gas in the kitchen")?.id, "gas");
  const block = emergencyBlock(plumbing, matchEmergency(plumbing, "pipe burst!")!, "en");
  assert.ok(block.type === "emergency" && block.contacts[0]!.tel === "tel:18002255782");
});

test("the WhatsApp message carries the booking in the visitor's language", () => {
  const s: Intake = { flow: "price", service: "general_servicing", qty: 3, when: "this_week", slot: "morning", area: "east" };
  const text = customerWhatsappText(aircon, s, "zh", { ref: "NG-ABCD" });
  assert.match(text, /常规保养 × 3 台/);
  assert.match(text, /NG-ABCD/);
  assert.match(whatsappUrl("+65 0000 0000", text), /^https:\/\/wa\.me\/6500000000\?text=/);
});

test("reference numbers avoid look-alike characters", () => {
  for (let i = 0; i < 200; i++) assert.match(makeRef("NG"), /^NG-[2-9A-HJ-NP-Z]{4}$/);
});

// ===== BAGIAN 6: Texts and opening hours =====
test("every language has every interface text", () => {
  for (const lang of LANGS) assert.deepEqual(missingKeys(lang), [], lang);
});

test("opening hours follow the business's time zone", () => {
  assert.equal(isOpen(aircon, TUE_10AM), true);
  // Sunday 2026-11-01 12:00 Singapore: closed, opens Monday 09:00.
  const sunday = new Date("2026-11-01T04:00:00Z");
  assert.equal(isOpen(aircon, sunday), false);
  assert.deepEqual(nextOpening(aircon, sunday), { day: 1, time: "09:00", inDays: 1 });
});
