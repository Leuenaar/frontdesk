/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/boot.ts
 * TUJUAN  : Menyusun semua bagian server dari pengaturan: model embedding,
 *           daftar bisnis, otak AI (atau mock tanpa kunci API),
 *           penyimpanan, pembatas, notifikasi. Dipakai server.ts dan
 *           skrip terminal (ask, jobs, purge), jadi susunannya sama.
 * BAGIAN  : 1 Model embedding  2 Menyusun semuanya  3 Hapus data lama
 * KALAU DIMINTA MENGUBAH
 *   - Jadwal hapus data lama (tiap 6 jam): BAGIAN 3
 * ========================================================================== */
import { join } from "node:path";
import { createE5Embedder, createFakeEmbedder, type Embedder } from "@frontdesk/embed";
import { createAnthropicClient, metered } from "./ai/anthropic";
import { createAiBrain, type Brain } from "./ai/brain";
import { createMockBrain } from "./ai/mock";
import type { ChatDeps } from "./chat";
import type { JobDeps } from "./jobs";
import { createLimiter, type Limiter } from "./limiter";
import type { Settings } from "./settings";
import { createStore } from "./store/stores";
import type { Store } from "./store/types";
import { loadTenants, type Registry } from "./tenants";

// ===== BAGIAN 1: Embedding model =====
export function createEmbedder(settings: Settings): Embedder {
  return settings.embeddings === "fake" ? createFakeEmbedder() : createE5Embedder({ cacheDir: settings.modelCacheDir });
}

// ===== BAGIAN 2: Assembling everything =====
export interface Booted {
  registry: Registry;
  brain: Brain;
  store: Store;
  limiter: Limiter;
  chat: ChatDeps;
  jobs: JobDeps;
}

export async function boot(settings: Settings, env: Record<string, string | undefined>, log: (m: string) => void, overrides: { fetchFn?: typeof fetch; brain?: Brain; store?: Store } = {}): Promise<Booted> {
  const embedder = createEmbedder(settings);
  const registry = await loadTenants(settings.tenantsDir, embedder, join(settings.dataDir, "cache"), log);
  const limiter = createLimiter(settings.limits);
  const brain =
    overrides.brain ??
    (settings.anthropic
      ? createAiBrain(metered(createAnthropicClient(settings.anthropic, overrides.fetchFn), (n) => limiter.addTokens(n)), {
          router: settings.anthropic.routerEffort,
          answer: settings.anthropic.answerEffort,
        })
      : createMockBrain());
  const store = overrides.store ?? createStore(settings.store, { dataDir: settings.dataDir, ...(settings.supabase ? { supabase: settings.supabase } : {}) });
  const chat: ChatDeps = { brain, fallbackBrain: createMockBrain(), store, limiter, log };
  const jobs: JobDeps = {
    store,
    notify: { env, ...(overrides.fetchFn ? { fetchFn: overrides.fetchFn } : {}), ...(settings.smtp ? { smtp: settings.smtp } : {}), ...(settings.publicUrl ? { publicUrl: settings.publicUrl } : {}), log },
  };
  return { registry, brain, store, limiter, chat, jobs };
}

// ===== BAGIAN 3: Deleting old data =====
export async function purgeAll(registry: Registry, store: Store, now: Date, log: (m: string) => void): Promise<void> {
  for (const { tenant } of registry.values()) {
    const before = new Date(now.getTime() - tenant.retentionDays * 86_400_000).toISOString();
    try {
      const r = await store.purge(tenant.slug, before);
      if (r.jobs || r.unanswered) log(`purged ${tenant.slug}: ${r.jobs} jobs, ${r.unanswered} questions older than ${tenant.retentionDays} days`);
    } catch (e) {
      log(`purge failed for ${tenant.slug}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

export const PURGE_EVERY_MS = 6 * 3_600_000;
