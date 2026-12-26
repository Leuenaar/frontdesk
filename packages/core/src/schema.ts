/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/schema.ts
 * TUJUAN  : Bentuk resmi config satu bisnis (tenant.json). Server menolak
 *           start kalau config salah, jadi kesalahan ketahuan sebelum
 *           pengunjung melihatnya.
 * BAGIAN  : 1 Teks dan dasar  2 Harga layanan  3 Layanan dan masalah
 *           4 Biaya tambahan dan area  5 Darurat  6 Jam buka
 *           7 Notifikasi, widget, admin  8 Config lengkap dan pemeriksaan silang
 * KALAU DIMINTA MENGUBAH
 *   - Menambah jenis harga baru: BAGIAN 2, lalu pricing.ts
 *   - Menambah kolom config: bagian yang sesuai, lalu isi di tenants/<slug>/tenant.json
 * ========================================================================== */
import { z } from "zod";
import { LANGS } from "./text";

// ===== BAGIAN 1: Texts and basics =====
const lang = z.enum(LANGS);
const optionalText = z.string().min(1).optional();
export const ltext = z
  .object({ en: z.string().min(1), zh: optionalText, ms: optionalText, ta: optionalText, id: optionalText })
  .strict();
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "ids use lowercase letters, digits, - and _");
const money = z.number().nonnegative().max(1_000_000);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM, 24-hour");

// ===== BAGIAN 2: Service pricing =====
export const pricingSchema = z.discriminatedUnion("type", [
  /** Same price for every unit, cheaper from a quantity tier ("3 or more units: $45 each"). */
  z.object({
    type: z.literal("per_unit"),
    tiers: z.array(z.object({ from: z.number().int().min(1), price: money })).min(1),
    minCharge: money.optional(),
  }),
  /** One price for the whole job. */
  z.object({ type: z.literal("fixed"), price: money }),
  /** A starting price; the final price is set after the technician sees the job. */
  z.object({ type: z.literal("from"), price: money, note: ltext }),
  /** A paid inspection or site visit; the work itself is quoted on site. */
  z.object({ type: z.literal("inspection"), fee: money, waivedIfProceed: z.boolean().default(false), note: ltext }),
]);

// ===== BAGIAN 3: Services and problems =====
export const serviceSchema = z.object({
  id,
  name: ltext,
  description: ltext,
  pricing: pricingSchema,
  /** Asked only for per-unit services. */
  quantity: z
    .object({
      question: ltext,
      /** Plural, as in "3 units". */
      unit: ltext,
      /** Singular, as in "S$40 / unit". Defaults to unit. */
      per: ltext.optional(),
      max: z.number().int().min(1).max(10000).default(20),
      presets: z.array(z.number().int().min(1)).min(1).max(6).default([1, 2, 3, 4]),
    })
    .optional(),
  /** Rough time on site, shown to the visitor ("about 1.5 h"). For per_unit services this is the time PER UNIT. */
  durationMins: z.number().int().min(10).max(60 * 24 * 60).optional(),
  popular: z.boolean().default(false),
});

export const issueSchema = z.object({
  id,
  label: ltext,
  /** One short sentence on the likely cause, written by the business. Shown as "what this usually means". */
  likely: ltext,
  /** Services that fix this problem, best first. */
  recommend: z.array(id).min(1).max(4),
  /** When set, picking this problem shows the safety card first. */
  emergency: id.optional(),
  /** Same-day jobs are suggested first. */
  urgent: z.boolean().default(false),
});

// ===== BAGIAN 4: Surcharges and areas =====
export const SLOTS = ["morning", "afternoon", "evening"] as const;
export const WHENS = ["asap", "tomorrow", "this_week", "weekend", "date"] as const;

export const modifierSchema = z.object({
  id,
  label: ltext,
  kind: z.enum(["flat", "per_unit", "percent"]),
  amount: z.number().min(-1_000_000).max(1_000_000),
  /** Every condition that is set must match. 0 = Sunday ... 6 = Saturday. */
  when: z
    .object({
      days: z.array(z.number().int().min(0).max(6)).min(1).optional(),
      slots: z.array(z.enum(SLOTS)).min(1).optional(),
      timing: z.array(z.enum(WHENS)).min(1).optional(),
      areas: z.array(id).min(1).optional(),
      /** Applies when fewer units than this are booked (a call-out fee for small jobs). */
      unitsBelow: z.number().int().min(2).optional(),
      services: z.array(id).min(1).optional(),
    })
    .strict(),
});

export const areaSchema = z.object({ id, label: ltext });

// ===== BAGIAN 5: Emergencies =====
export const emergencySchema = z.object({
  id,
  /** Words that trigger the safety card, in any language. Matched without accents and case. */
  phrases: z.array(z.string().min(2)).min(1),
  title: ltext,
  steps: z.array(ltext).min(1).max(6),
  contacts: z.array(z.object({ label: ltext, phone: z.string().min(3) })).max(4),
});

// ===== BAGIAN 6: Opening hours =====
const dayHours = z.array(z.tuple([hhmm, hhmm])).max(3);
export const hoursSchema = z.object({
  mon: dayHours,
  tue: dayHours,
  wed: dayHours,
  thu: dayHours,
  fri: dayHours,
  sat: dayHours,
  sun: dayHours,
});

// ===== BAGIAN 7: Notifications, widget, admin =====
/** Secrets are never written in the config: the config names the environment variable that holds them. */
const envName = z.string().regex(/^[A-Z][A-Z0-9_]{2,63}$/, "an environment variable name in CAPITALS");
export const notifySchema = z
  .object({
    telegram: z.object({ botTokenEnv: envName, chatIdEnv: envName }).optional(),
    email: z.object({ toEnv: envName }).optional(),
    webhook: z.object({ urlEnv: envName, secretEnv: envName.optional() }).optional(),
  })
  .default({});

export const widgetSchema = z.object({
  launcher: ltext,
  greeting: ltext,
  /** A small bubble next to the launcher, shown once per visit. */
  nudge: z.object({ text: ltext, delaySeconds: z.number().int().min(3).max(120).default(8) }).optional(),
  position: z.enum(["right", "left"]).default("right"),
  showPoweredBy: z.boolean().default(true),
});

// ===== BAGIAN 8: The whole config and cross-checks =====
export const tenantSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/),
    name: z.string().min(2).max(60),
    /** Short prefix for job reference numbers, e.g. NG-4K7P. */
    refPrefix: z.string().regex(/^[A-Z]{2,4}$/),
    vertical: z.enum(["aircon", "plumbing", "electrical", "renovation", "cleaning", "pest", "other"]),
    /** A fictional business used for demos: contact details are masked in the dashboard and jobs are deleted after a day. */
    demo: z.boolean().default(false),
    locale: z.object({
      timezone: z.string().min(3),
      currency: z.string().length(3),
      currencySymbol: z.string().min(1).max(4),
      defaultLang: lang,
      languages: z.array(lang).min(1),
      phonePrefix: z.string().regex(/^\+\d{1,4}$/),
    }),
    brand: z.object({
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      ink: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#14181F"),
      initials: z.string().min(1).max(3),
      tagline: ltext,
    }),
    contact: z.object({
      /** Digits only, with country code, as wa.me expects it. */
      whatsapp: z.string().regex(/^\d{8,15}$/),
      phone: z.string().min(6),
      email: z.string().email().optional(),
      area: ltext,
    }),
    /** Where the business's own pages live. Sources and the price list link here. A path ("/demo/x#prices") or a full URL. */
    links: z.object({ website: z.string().min(1).optional(), prices: z.string().min(1).optional() }).default({}),
    hours: hoursSchema,
    /** What happens after a booking, in the business's own words. */
    replyPromise: ltext,
    trust: z.array(ltext).max(3).default([]),
    services: z.array(serviceSchema).min(1).max(30),
    issues: z.array(issueSchema).max(12).default([]),
    modifiers: z.array(modifierSchema).max(20).default([]),
    areas: z.array(areaSchema).max(12).default([]),
    /** The question for the areas step, when "Where is the job?" does not fit (e.g. "What type of home?"). */
    areaQuestion: ltext.optional(),
    tax: z.object({ label: z.string().min(2).max(12), rate: z.number().min(0).max(0.5), included: z.boolean() }),
    emergencies: z.array(emergencySchema).max(6).default([]),
    widget: widgetSchema,
    notify: notifySchema,
    allowedOrigins: z.array(z.string().url()).default([]),
    admin: z.object({ tokenEnv: envName }),
    retentionDays: z.number().int().min(1).max(730).default(180),
  })
  .superRefine((t, ctx) => {
    const serviceIds = new Set<string>();
    for (const [i, s] of t.services.entries()) {
      if (serviceIds.has(s.id)) ctx.addIssue({ code: "custom", path: ["services", i, "id"], message: `duplicate service id "${s.id}"` });
      serviceIds.add(s.id);
      if (s.pricing.type === "per_unit") {
        if (!s.quantity) ctx.addIssue({ code: "custom", path: ["services", i, "quantity"], message: "a per_unit service needs a quantity question" });
        const froms = s.pricing.tiers.map((tier) => tier.from);
        if (froms[0] !== 1) ctx.addIssue({ code: "custom", path: ["services", i, "pricing", "tiers"], message: "the first tier must start at 1" });
        if (froms.some((f, j) => j > 0 && f <= froms[j - 1]!)) ctx.addIssue({ code: "custom", path: ["services", i, "pricing", "tiers"], message: "tiers must go up" });
      }
    }
    const emergencyIds = new Set(t.emergencies.map((e) => e.id));
    const areaIds = new Set(t.areas.map((a) => a.id));
    for (const [i, issue] of t.issues.entries()) {
      for (const sid of issue.recommend) {
        if (!serviceIds.has(sid)) ctx.addIssue({ code: "custom", path: ["issues", i, "recommend"], message: `unknown service "${sid}"` });
      }
      if (issue.emergency && !emergencyIds.has(issue.emergency)) {
        ctx.addIssue({ code: "custom", path: ["issues", i, "emergency"], message: `unknown emergency "${issue.emergency}"` });
      }
    }
    for (const [i, m] of t.modifiers.entries()) {
      for (const a of m.when.areas ?? []) if (!areaIds.has(a)) ctx.addIssue({ code: "custom", path: ["modifiers", i, "when", "areas"], message: `unknown area "${a}"` });
      for (const s of m.when.services ?? []) if (!serviceIds.has(s)) ctx.addIssue({ code: "custom", path: ["modifiers", i, "when", "services"], message: `unknown service "${s}"` });
      if (m.kind === "percent" && Math.abs(m.amount) > 100) ctx.addIssue({ code: "custom", path: ["modifiers", i, "amount"], message: "percent must be between -100 and 100" });
    }
    if (!t.locale.languages.includes(t.locale.defaultLang)) {
      ctx.addIssue({ code: "custom", path: ["locale", "languages"], message: "languages must include defaultLang" });
    }
  });

export type TenantInput = z.input<typeof tenantSchema>;
export type Tenant = z.output<typeof tenantSchema>;
export type Service = Tenant["services"][number];
export type Pricing = Service["pricing"];
export type Issue = Tenant["issues"][number];
export type Modifier = Tenant["modifiers"][number];
export type Emergency = Tenant["emergencies"][number];
export type Slot = (typeof SLOTS)[number];
export type When = (typeof WHENS)[number];
export type DayKey = keyof Tenant["hours"];

export function parseTenant(raw: unknown): Tenant {
  return tenantSchema.parse(raw);
}
