/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/scripts/jobs.ts
 * TUJUAN  : npm run jobs -- <slug>
 *           Mencetak booking terbaru dan pertanyaan yang tidak terjawab
 *           dari terminal (data lengkap, tanpa penyamaran).
 * BAGIAN  : 1 Cetak
 * ========================================================================== */
import { formatMoney } from "@frontdesk/core";
import { setup } from "./cli";

// ===== BAGIAN 1: Print =====
const slug = process.argv[2];
const { registry, store } = await setup({ quiet: true });
for (const { tenant } of registry.values()) {
  if (slug && tenant.slug !== slug) continue;
  const jobs = await store.listJobs(tenant.slug, 30);
  console.log(`\n${tenant.name}: ${jobs.length} recent booking requests (store: ${store.kind})`);
  for (const j of jobs) {
    console.log(`  ${j.createdAt.slice(0, 16)} ${j.ref} [${j.status}] ${j.serviceName} ${formatMoney(j.estimateTotal, tenant.locale.currencySymbol)} ${j.contact.name} ${j.contact.phone}${j.afterHours ? " (after hours)" : ""}`);
  }
  const q = await store.listUnanswered(tenant.slug, 15);
  if (q.length) console.log(`  unanswered: ${q.map((x) => `"${x.question}"`).join("; ")}`);
}
