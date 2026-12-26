/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/limiter.ts
 * TUJUAN  : Pembatas pemakaian supaya biaya AI tidak bisa dihabiskan orang
 *           iseng: batas pesan per alamat (per 10 menit dan per hari),
 *           anggaran token harian, jumlah chat bersamaan. Klik tombol
 *           (tanpa AI) punya batas sendiri yang jauh lebih longgar. Pesan
 *           darurat selalu lolos.
 * BAGIAN  : 1 Bentuk hasil  2 Pembuat limiter  3 Cek pesan  4 Token
 * KALAU DIMINTA MENGUBAH
 *   - Angka batas: .env (RATE_LIMIT_PER_10_MIN, RATE_LIMIT_PER_DAY,
 *     ACTIONS_PER_10_MIN, DAILY_TOKEN_BUDGET, MAX_CONCURRENT_CHATS)
 * ========================================================================== */
import { createHash, randomBytes } from "node:crypto";

// ===== BAGIAN 1: Result =====
export type LimitReason = "burst" | "daily" | "budget" | "busy";
export type Admission = { ok: true; release: () => void } | { ok: false; reason: LimitReason; retryAfterSec: number };

export interface LimiterOptions {
  perWindow: number;
  actionsPerWindow: number;
  perDay: number;
  dailyTokens: number;
  maxConcurrent: number;
  windowMs?: number;
  now?: () => number;
}

export interface Limiter {
  /** kind "message" may call the model; "action" is a tapped button (no model call); "emergency" always passes. */
  admit(address: string | undefined, kind: "message" | "action" | "emergency"): Admission;
  addTokens(n: number): void;
  stats(): { day: string; tokens: number; inFlight: number };
}

// ===== BAGIAN 2: Building the limiter =====
export function createLimiter(o: LimiterOptions): Limiter {
  const windowMs = o.windowMs ?? 10 * 60_000;
  const now = o.now ?? Date.now;
  const salt = randomBytes(16).toString("hex");
  const entries = new Map<string, { messages: number[]; actions: number[]; day: string; dayCount: number }>();
  let day = "";
  let tokens = 0;
  let inFlight = 0;

  const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const toMidnight = (ms: number) => Math.max(1, Math.ceil((86_400_000 - (ms % 86_400_000)) / 1000));
  // Addresses are hashed with a random salt: the limiter never keeps a readable IP.
  const keyOf = (a: string | undefined) => createHash("sha256").update(salt).update(a ?? "unknown").digest("hex").slice(0, 16);

  return {
    // ===== BAGIAN 3: Checking one request =====
    admit(address, kind) {
      const ms = now();
      if (dayOf(ms) !== day) {
        day = dayOf(ms);
        tokens = 0;
      }
      if (kind === "emergency") return { ok: true, release: () => {} };
      const key = keyOf(address);
      const e = entries.get(key) ?? { messages: [], actions: [], day, dayCount: 0 };
      entries.delete(key);
      entries.set(key, e);
      if (entries.size > 20_000) entries.delete(entries.keys().next().value!);
      e.messages = e.messages.filter((t) => ms - t < windowMs);
      e.actions = e.actions.filter((t) => ms - t < windowMs);
      if (e.day !== day) {
        e.day = day;
        e.dayCount = 0;
      }
      const retry = (list: number[]) => Math.max(1, Math.ceil(((list[0] ?? ms) + windowMs - ms) / 1000));
      if (kind === "action") {
        if (e.actions.length >= o.actionsPerWindow) return { ok: false, reason: "burst", retryAfterSec: retry(e.actions) };
        e.actions.push(ms);
        return { ok: true, release: () => {} };
      }
      if (tokens >= o.dailyTokens) return { ok: false, reason: "budget", retryAfterSec: toMidnight(ms) };
      if (e.dayCount >= o.perDay) return { ok: false, reason: "daily", retryAfterSec: toMidnight(ms) };
      if (e.messages.length >= o.perWindow) return { ok: false, reason: "burst", retryAfterSec: retry(e.messages) };
      if (inFlight >= o.maxConcurrent) return { ok: false, reason: "busy", retryAfterSec: 5 };
      e.messages.push(ms);
      e.dayCount++;
      inFlight++;
      let released = false;
      return {
        ok: true,
        release: () => {
          if (!released) {
            released = true;
            inFlight--;
          }
        },
      };
    },

    // ===== BAGIAN 4: Tokens =====
    addTokens(n) {
      if (Number.isFinite(n) && n > 0) tokens += n;
    },
    stats: () => ({ day, tokens, inFlight }),
  };
}
