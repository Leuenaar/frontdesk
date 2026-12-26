import { join } from "node:path";
import { boot } from "../boot";
import { ROOT, loadEnvFile, loadSettings } from "../settings";

// Setup
export async function setup(options: { quiet?: boolean } = {}) {
  loadEnvFile(process.env.FRONTDESK_ENV ?? join(ROOT, ".env"));
  const settings = loadSettings(process.env);
  const log = options.quiet ? () => {} : (m: string) => console.log(m);
  return { settings, ...(await boot(settings, process.env, log)) };
}

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
