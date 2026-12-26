/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/settings.ts
 * TUJUAN  : Membaca pengaturan server dari file .env dan environment: port,
 *           folder bisnis, penyimpanan, kunci Anthropic, SMTP, batas
 *           pemakaian. Salah isi = server menolak start dengan pesan jelas.
 * BAGIAN  : 1 Pembaca file .env  2 Pembaca angka  3 Bentuk pengaturan
 *           4 Fungsi utama
 * KALAU DIMINTA MENGUBAH
 *   - Port bawaan (3002): BAGIAN 4
 *   - Batas pesan bawaan: BAGIAN 4 (limits)
 *   - Model AI bawaan: BAGIAN 4 (ANTHROPIC_MODEL)
 * ========================================================================== */
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The repository root (two folders above apps/server). */
export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

// ===== BAGIAN 1: Reading a .env file =====
/** Minimal KEY=value reader. Values already in the environment win, so systemd or the shell can override the file. */
export function loadEnvFile(path: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!existsSync(path)) return false;
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (env[key] === undefined) env[key] = value;
  }
  return true;
}

// ===== BAGIAN 2: Reading numbers =====
function int(env: Record<string, string | undefined>, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be a whole number from ${min} to ${max} (got "${raw}")`);
  return n;
}

function oneOf<T extends string>(env: Record<string, string | undefined>, name: string, options: readonly T[], fallback: T): T {
  const raw = env[name]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (!(options as readonly string[]).includes(raw)) throw new Error(`${name} must be one of ${options.join(", ")} (got "${raw}")`);
  return raw as T;
}

// ===== BAGIAN 3: Settings shape =====
export interface Settings {
  port: number;
  host: string;
  trustProxy: number;
  tenantsDir: string;
  dataDir: string;
  /** Where the embedding model files are kept (about 118 MB, downloaded once). */
  modelCacheDir: string;
  webDist: string;
  store: "file" | "supabase" | "memory";
  supabase?: { url: string; key: string };
  anthropic?: { apiKey: string; model: string; answerEffort: string; routerEffort: string };
  embeddings: "e5" | "fake";
  smtp?: { host: string; port: number; user?: string; pass?: string; from: string };
  publicUrl?: string;
  limits: { perWindow: number; actionsPerWindow: number; perDay: number; dailyTokens: number; maxConcurrent: number };
}

// ===== BAGIAN 4: Main function =====
export function loadSettings(env: Record<string, string | undefined> = process.env): Settings {
  const path = (value: string | undefined, fallback: string) => {
    const p = value?.trim() || fallback;
    return isAbsolute(p) ? p : resolve(ROOT, p);
  };
  const store = oneOf(env, "STORE", ["file", "supabase", "memory"] as const, "file");
  const supabaseUrl = env.SUPABASE_URL?.trim();
  const supabaseKey = env.SUPABASE_SERVICE_KEY?.trim();
  if (store === "supabase" && (!supabaseUrl || !supabaseKey)) throw new Error("STORE=supabase needs SUPABASE_URL and SUPABASE_SERVICE_KEY");
  const apiKey = env.ANTHROPIC_API_KEY?.trim();
  const smtpHost = env.SMTP_HOST?.trim();
  return {
    port: int(env, "PORT", 3002, 1, 65535),
    host: env.HOST?.trim() || "127.0.0.1",
    trustProxy: int(env, "TRUST_PROXY", 0, 0, 10),
    tenantsDir: path(env.TENANTS_DIR, "tenants"),
    dataDir: path(env.DATA_DIR, "data"),
    modelCacheDir: path(env.MODEL_CACHE_DIR, "data/models"),
    webDist: path(env.WEB_DIST, "apps/web/dist"),
    store,
    ...(supabaseUrl && supabaseKey ? { supabase: { url: supabaseUrl.replace(/\/+$/, ""), key: supabaseKey } } : {}),
    ...(apiKey
      ? {
          anthropic: {
            apiKey,
            model: env.ANTHROPIC_MODEL?.trim() || "claude-haiku-5-5",
            answerEffort: oneOf(env, "ANTHROPIC_EFFORT", ["low", "medium", "high", "default"] as const, "low"),
            routerEffort: oneOf(env, "ANTHROPIC_ROUTER_EFFORT", ["low", "medium", "high", "default"] as const, "low"),
          },
        }
      : {}),
    embeddings: oneOf(env, "EMBEDDINGS", ["e5", "fake"] as const, "e5"),
    ...(smtpHost
      ? {
          smtp: {
            host: smtpHost,
            port: int(env, "SMTP_PORT", 587, 1, 65535),
            ...(env.SMTP_USER ? { user: env.SMTP_USER } : {}),
            ...(env.SMTP_PASS ? { pass: env.SMTP_PASS } : {}),
            from: env.SMTP_FROM?.trim() || "Frontdesk <no-reply@localhost>",
          },
        }
      : {}),
    ...(env.PUBLIC_URL?.trim() ? { publicUrl: env.PUBLIC_URL.trim().replace(/\/+$/, "") } : {}),
    limits: {
      perWindow: int(env, "RATE_LIMIT_PER_10_MIN", 20, 1, 1000),
      actionsPerWindow: int(env, "ACTIONS_PER_10_MIN", 200, 1, 10000),
      perDay: int(env, "RATE_LIMIT_PER_DAY", 150, 1, 100000),
      dailyTokens: int(env, "DAILY_TOKEN_BUDGET", 3_000_000, 1000, 2_000_000_000),
      maxConcurrent: int(env, "MAX_CONCURRENT_CHATS", 8, 1, 1000),
    },
  };
}
