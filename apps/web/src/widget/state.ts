/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/widget/state.ts
 * TUJUAN  : Ingatan widget di tab browser (sessionStorage): percakapan,
 *           status booking, bahasa. Bertahan saat halaman di-reload,
 *           hilang saat tab ditutup. Tanpa akun, tanpa cookie.
 *           Juga warna turunan dari warna merek bisnis.
 * BAGIAN  : 1 Bentuk ingatan  2 Simpan dan baca  3 Warna merek
 * KALAU DIMINTA MENGUBAH
 *   - Jumlah pesan yang diingat (60): BAGIAN 2 (MAX_MESSAGES)
 * ========================================================================== */
import type { Block, Intake, Lang, ReplyKind, Turn } from "@frontdesk/core/types";

// ===== BAGIAN 1: State shape =====
export type Msg =
  | { id: string; role: "user"; text: string }
  | { id: string; role: "bot"; kind: ReplyKind | "welcome"; blocks: Block[] };

export interface Saved {
  sessionId: string;
  lang: Lang;
  intake: Intake;
  history: Turn[];
  messages: Msg[];
  left: number;
  nudgeDone: boolean;
  open: boolean;
}

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));

// ===== BAGIAN 2: Saving and reading =====
const MAX_MESSAGES = 60;
const key = (slug: string) => `frontdesk:${slug}`;

export function load(slug: string): Saved | undefined {
  try {
    const raw = sessionStorage.getItem(key(slug));
    if (!raw) return undefined;
    const s = JSON.parse(raw) as Saved;
    // An emergency reply is not restored: after a reload the visitor starts calm, the card is not shown again out of context.
    return s && typeof s.sessionId === "string" && Array.isArray(s.messages) ? s : undefined;
  } catch {
    return undefined;
  }
}

export function save(slug: string, s: Saved): void {
  try {
    sessionStorage.setItem(key(slug), JSON.stringify({ ...s, messages: s.messages.slice(-MAX_MESSAGES), history: s.history.slice(-8) }));
  } catch {
    // Private mode or full storage: the chat still works, it just does not survive a reload.
  }
}

export function clear(slug: string): void {
  try {
    sessionStorage.removeItem(key(slug));
  } catch {
    /* nothing to do */
  }
}

// ===== BAGIAN 3: Brand colours =====
function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex).map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const mix = (hex: string, withHex: string, amount: number) => {
  const a = rgb(hex);
  const b = rgb(withHex);
  return `#${a.map((c, i) => Math.round(c * (1 - amount) + b[i]! * amount).toString(16).padStart(2, "0")).join("")}`;
};

/** CSS variables for one brand: the brand colour, readable text on it, and soft tints. */
export function brandVars(color: string, ink: string): Record<string, string> {
  const onBrand = lum(color) > 0.45 ? ink : "#ffffff";
  return {
    "--fd-brand": color,
    "--fd-on-brand": onBrand,
    "--fd-brand-strong": mix(color, "#000000", 0.18),
    "--fd-tint": mix(color, "#ffffff", 0.9),
    "--fd-tint-2": mix(color, "#ffffff", 0.8),
    "--fd-ink": ink,
  };
}
