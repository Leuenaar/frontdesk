import { estimate, formatMoney, isOpen, pick, priceTag } from "@frontdesk/core";
import { arg, setup } from "./cli";

// Check
const { registry } = await setup({ quiet: true });
const only = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : arg("tenant");
for (const { tenant: t, knowledge } of registry.values()) {
  if (only && t.slug !== only) continue;
  console.log(`\n${t.name} (${t.slug})${t.demo ? " [demo]" : ""}`);
  console.log(`  languages: ${t.locale.languages.join(", ")}, ${t.tax.label} ${t.tax.rate * 100}% ${t.tax.included ? "included" : "added"}`);
  console.log(`  open now: ${isOpen(t) ? "yes" : "no"}, knowledge chunks: ${knowledge.chunks.length}`);
  for (const s of t.services) {
    const e = estimate(t, { serviceId: s.id, qty: s.quantity?.presets[0] ?? 1, timing: { when: "this_week", slot: "morning" }, ...(t.areas[0] ? { areaId: t.areas[0].id } : {}) }, "en");
    console.log(`  - ${pick(s.name, "en")}: ${priceTag(t, s, "en")}; example ${e.qty} → ${formatMoney(e.total, e.symbol)}`);
  }
  const n = t.notify;
  const ready = (envName?: string) => (envName && process.env[envName] ? "ready" : "not set");
  if (n.telegram) console.log(`  telegram: ${ready(n.telegram.botTokenEnv)} / chat ${ready(n.telegram.chatIdEnv)}`);
  if (n.email) console.log(`  email: ${ready(n.email.toEnv)}`);
  if (n.webhook) console.log(`  webhook: ${ready(n.webhook.urlEnv)}`);
  console.log(`  dashboard key (${t.admin.tokenEnv}): ${process.env[t.admin.tokenEnv] ? "set" : t.demo ? "not set (demo view only)" : "NOT SET: dashboard closed"}`);
}
