/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/scripts/ask.ts
 * TUJUAN  : npm run ask -- <slug> "pertanyaan"
 *           Mengirim satu pesan lewat jalur yang sama dengan widget dan
 *           mencetak balasannya. Untuk mengetes tanpa membuka browser.
 * BAGIAN  : 1 Kirim dan cetak
 * ========================================================================== */
import { randomUUID } from "node:crypto";
import { handleChat } from "../chat";
import { setup } from "./cli";

// ===== BAGIAN 1: Send and print =====
const [slug, ...words] = process.argv.slice(2);
const message = words.join(" ").trim();
if (!slug || !message) {
  console.log('Usage: npm run ask -- aircon "How much for 3 units general servicing?"');
  process.exit(1);
}
const { registry, chat, brain } = await setup({ quiet: true });
const loaded = registry.get(slug);
if (!loaded) throw new Error(`Unknown business "${slug}". Known: ${[...registry.keys()].join(", ")}`);
const started = Date.now();
const { reply } = await handleChat(chat, loaded, { sessionId: randomUUID(), message, intake: {}, history: [] }, "cli");
console.log(`mode ${brain.mode}, ${Date.now() - started} ms, kind ${reply.kind}, lang ${reply.lang}\n`);
for (const b of reply.blocks) {
  if (b.type === "text") console.log(b.text);
  else if (b.type === "choices") console.log(`[choices] ${b.options.map((o) => o.label + (o.hint ? ` (${o.hint})` : "")).join(" | ")}`);
  else if (b.type === "sources") console.log(`[sources] ${b.items.map((i) => `${i.title} ${i.url}`).join(" | ")}`);
  else if (b.type === "estimate") console.log(`[estimate] ${b.formatted.lines.map((l) => `${l.label} ${l.amount}`).join("; ")}; total ${b.formatted.total}`);
  else if (b.type === "emergency") console.log(`[emergency] ${b.title}: ${b.steps.join(" / ")}`);
  else if (b.type === "progress") console.log(`[${b.label}]`);
  else console.log(`[${b.type}]`);
}
console.log(`\nbooking state: ${JSON.stringify(reply.intake)}`);
