import { z } from "zod";
import { LANGS } from "./text";

const lang = z.enum(LANGS);
const optionalText = z.string().min(1).optional();
export const ltext = z
  .object({ en: z.string().min(1), zh: optionalText, ms: optionalText, ta: optionalText, id: optionalText })
  .strict();
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/, "ids use lowercase letters, digits, - and _");
const money = z.number().nonnegative().max(1_000_000);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "use HH:MM, 24-hour");

export const pricingSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("per_unit"),
    tiers: z.array(z.object({ from: z.number().int().min(1), price: money })).min(1),
    minCharge: money.optional(),
  }),
  z.object({ type: z.literal("fixed"), price: money }),
  z.object({ type: z.literal("from"), price: money, note: ltext }),
  z.object({ type: z.literal("inspection"), fee: money, waivedIfProceed: z.boolean().default(false), note: ltext }),
]);

export const serviceSchema = z.object({
  id,
  name: ltext,
  description: ltext,
  pricing: pricingSchema,
  quantity: z
    .object({
      question: ltext,
      unit: ltext,
      per: ltext.optional(),
      max: z.number().int().min(1).max(10000).default(20),
      presets: z.array(z.number().int().min(1)).min(1).max(6).default([1, 2, 3, 4]),
    })
    .optional(),
  durationMins: z.number().int().min(10).max(60 * 24 * 60).optional(),
  popular: z.boolean().default(false),
});

export const issueSchema = z.object({
  id,
  label: ltext,
  likely: ltext,
  recommend: z.array(id).min(1).max(4),
  emergency: id.optional(),
  urgent: z.boolean().default(false),
});

export const SLOTS = ["morning", "afternoon", "evening"] as const;
export const WHENS = ["asap", "tomorrow", "this_week", "weekend", "date"] as const;

export const modifierSchema = z.object({
  id,
  label: ltext,
  kind: z.enum(["flat", "per_unit", "percent"]),
  amount: z.number().min(-1_000_000).max(1_000_000),
  when: z
    .object({
      days: z.array(z.number().int().min(0).max(6)).min(1).optional(),
      slots: z.array(z.enum(SLOTS)).min(1).optional(),
      timing: z.array(z.enum(WHENS)).min(1).optional(),
      areas: z.array(id).min(1).optional(),
      unitsBelow: z.number().int().min(2).optional(),
      services: z.array(id).min(1).optional(),
    })
    .strict(),
});

export const areaSchema = z.object({ id, label: ltext });

export const emergencySchema = z.object({
  id,
  phrases: z.array(z.string().min(2)).min(1),
  title: ltext,
  steps: z.array(ltext).min(1).max(6),
  contacts: z.array(z.object({ label: ltext, phone: z.string().min(3) })).max(4),
});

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
  nudge: z.object({ text: ltext, delaySeconds: z.number().int().min(3).max(120).default(8) }).optional(),
  position: z.enum(["right", "left"]).default("right"),
  showPoweredBy: z.boolean().default(true),
});

export const tenantSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,39}$/),
    name: z.string().min(2).max(60),
    refPrefix: z.string().regex(/^[A-Z]{2,4}$/),
    vertical: z.enum(["aircon", "plumbing", "electrical", "renovation", "cleaning", "pest", "other"]),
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
      whatsapp: z.string().regex(/^\d{8,15}$/),
      phone: z.string().min(6),
      email: z.string().email().optional(),
      area: ltext,
    }),
    links: z.object({ website: z.string().min(1).optional(), prices: z.string().min(1).optional() }).default({}),
    hours: hoursSchema,
    replyPromise: ltext,
    trust: z.array(ltext).max(3).default([]),
    services: z.array(serviceSchema).min(1).max(30),
    issues: z.array(issueSchema).max(12).default([]),
    modifiers: z.array(modifierSchema).max(20).default([]),
    areas: z.array(areaSchema).max(12).default([]),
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
