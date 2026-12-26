/* ============================================================================
 * PETA FILE
 * FILE    : apps/web/src/widget/state.test.ts
 * TUJUAN  : Uji kecil widget: warna teks di atas warna merek selalu
 *           terbaca, dan ingatan sessionStorage tahan rusak.
 * BAGIAN  : 1 Warna  2 Ingatan
 * ========================================================================== */
import assert from "node:assert/strict";
import { test } from "node:test";
import { brandVars, load, save } from "./state";

// ===== BAGIAN 1: Colours =====
test("text on the brand colour is white on dark brands and ink on light brands", () => {
  assert.equal(brandVars("#0F6E8C", "#0E1A22")["--fd-on-brand"], "#ffffff");
  assert.equal(brandVars("#FFC21A", "#14181F")["--fd-on-brand"], "#14181F");
  assert.match(brandVars("#1F5FBF", "#000000")["--fd-tint"]!, /^#[0-9a-f]{6}$/);
});

// ===== BAGIAN 2: Memory =====
test("saved state survives a round trip and broken storage is ignored", () => {
  const mem = new Map<string, string>();
  (globalThis as { sessionStorage?: unknown }).sessionStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, v),
    removeItem: (k: string) => void mem.delete(k),
  };
  save("x", { sessionId: "s", lang: "en", intake: {}, history: [], messages: [], left: 0, nudgeDone: true, open: false });
  assert.equal(load("x")?.sessionId, "s");
  mem.set("frontdesk:y", "{not json");
  assert.equal(load("y"), undefined);
});
