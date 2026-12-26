/* ============================================================================
 * PETA FILE
 * FILE    : packages/core/src/text.ts
 * TUJUAN  : Bahasa yang didukung dan teks multibahasa (LText). Satu tempat
 *           untuk memilih teks sesuai bahasa pengunjung, dengan cadangan
 *           ke bahasa Inggris.
 * BAGIAN  : 1 Daftar bahasa  2 Teks multibahasa  3 Pemilih teks  4 Isi {nama}
 * KALAU DIMINTA MENGUBAH
 *   - Menambah bahasa UI: BAGIAN 1 (LANGS) lalu isi teksnya di ui.ts
 * ========================================================================== */

// ===== BAGIAN 1: Supported interface languages =====
/** Languages the fixed interface texts are written in. Singapore's four official languages plus Indonesian. */
export const LANGS = ["en", "zh", "ms", "ta", "id"] as const;
export type Lang = (typeof LANGS)[number];

export const LANG_NAMES: Record<Lang, string> = {
  en: "English",
  zh: "中文",
  ms: "Bahasa Melayu",
  ta: "தமிழ்",
  id: "Bahasa Indonesia",
};

export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && (LANGS as readonly string[]).includes(value);
}

/** Maps any BCP-47 tag ("zh-Hans-SG", "ms-MY", "in") to a supported language, or undefined. */
export function toLang(tag: string | undefined | null): Lang | undefined {
  if (!tag) return undefined;
  const base = tag.toLowerCase().split(/[-_]/)[0] ?? "";
  if (base === "in") return "id"; // legacy code for Indonesian
  return isLang(base) ? base : undefined;
}

// ===== BAGIAN 2: Localized text =====
/** A text in several languages. English is required, every other language is optional and falls back to English. */
export type LText = { en: string } & Partial<Record<Lang, string>>;

// ===== BAGIAN 3: Picking the right language =====
export function pick(text: LText | string | undefined, lang: Lang): string {
  if (text === undefined) return "";
  if (typeof text === "string") return text;
  return text[lang] ?? text.en;
}

// ===== BAGIAN 4: Filling {placeholders} =====
/** Replaces {name} placeholders. Unknown placeholders are left as they are, so a missing value is visible in tests. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}
