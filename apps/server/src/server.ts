import { join } from "node:path";
import { createApp } from "./app";
import { PURGE_EVERY_MS, boot, purgeAll } from "./boot";
import { ROOT, loadEnvFile, loadSettings } from "./settings";

const log = (m: string) => console.log(`[frontdesk] ${m}`);

async function main() {
  // Settings
  const envFile = process.env.FRONTDESK_ENV ?? join(ROOT, ".env");
  if (loadEnvFile(envFile)) log(`settings read from ${envFile}`);
  const settings = loadSettings(process.env);

  // Assemble and listen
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

// Startup failure
main().catch((e) => {
  console.error(`[frontdesk] could not start: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
