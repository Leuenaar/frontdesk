/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/server.ts
 * TUJUAN  : Pintu masuk server. Membaca .env, menyusun semua bagian
 *           (boot.ts), memasang jadwal hapus data lama, lalu mendengarkan
 *           di port (bawaan 3002).
 * BAGIAN  : 1 Pengaturan  2 Menyusun dan menyalakan  3 Jika gagal start
 * KALAU DIMINTA MENGUBAH
 *   - Port: .env PORT
 *   - Teks yang tampil di log saat start: BAGIAN 2
 * ========================================================================== */
import { join } from "node:path";
import { createApp } from "./app";
import { PURGE_EVERY_MS, boot, purgeAll } from "./boot";
import { ROOT, loadEnvFile, loadSettings } from "./settings";

const log = (m: string) => console.log(`[frontdesk] ${m}`);

async function main() {
  // ===== BAGIAN 1: Settings =====
  const envFile = process.env.FRONTDESK_ENV ?? join(ROOT, ".env");
  if (loadEnvFile(envFile)) log(`settings read from ${envFile}`);
  const settings = loadSettings(process.env);

  // ===== BAGIAN 2: Assemble and listen =====
  const started = Date.now();
  const b = await boot(settings, process.env, log);
  const app = createApp({
    registry: b.registry,
    chat: b.chat,
    jobs: b.jobs,
    env: process.env,
    trustProxy: settings.trustProxy,
    webDist: settings.webDist,
    mode: b.brain.mode,
    log,
  });
  await purgeAll(b.registry, b.store, new Date(), log);
  setInterval(() => void purgeAll(b.registry, b.store, new Date(), log), PURGE_EVERY_MS).unref();
  app.listen(settings.port, settings.host, () => {
    log(`ready in ${Date.now() - started} ms on http://${settings.host}:${settings.port}`);
    log(`mode: ${b.brain.mode === "ai" ? `AI (${settings.anthropic?.model})` : "mock (no ANTHROPIC_API_KEY: keyword understanding, quoted answers)"}`);
    log(`store: ${b.store.kind}, businesses: ${[...b.registry.keys()].join(", ")}`);
  });
}

// ===== BAGIAN 3: Startup failure =====
main().catch((e) => {
  console.error(`[frontdesk] could not start: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
