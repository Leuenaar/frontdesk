/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/admin.ts
 * TUJUAN  : Angka untuk dashboard pemilik: jumlah booking, nilai pipeline,
 *           booking di luar jam kerja, layanan terlaris, bahasa
 *           pengunjung, grafik 14 hari, dan pertanyaan yang belum bisa
 *           dijawab website. Untuk bisnis demo, kontak disamarkan.
 * BAGIAN  : 1 Penyamaran kontak demo  2 Ringkasan dashboard
 *           3 Mengelompokkan pertanyaan tak terjawab
 * KALAU DIMINTA MENGUBAH
 *   - Rentang waktu ringkasan (30 hari, grafik 14 hari): BAGIAN 2
 * ========================================================================== */
import { addDays, localTime, normalize, type Tenant } from "@frontdesk/core";
import type { JobRecord, UnansweredRecord } from "./store/types";

// ===== BAGIAN 1: Masking demo contacts =====
export function maskJob(job: JobRecord): JobRecord {
  const digits = job.contact.phone.replace(/\D/g, "");
  return {
    ...job,
    contact: {
      ...job.contact,
      name: `${job.contact.name.trim().charAt(0).toUpperCase()}•••`,
      phone: `•••• ${digits.slice(-2).padStart(2, "•")}`,
      ...(job.contact.email ? { email: "•••@•••" } : {}),
      ...(job.contact.note ? { note: "(hidden in the demo)" } : {}),
    },
  };
}

// ===== BAGIAN 2: Dashboard summary =====
export function overview(tenant: Tenant, jobs: JobRecord[], unanswered: UnansweredRecord[], now: Date) {
  const tz = tenant.locale.timezone;
  const today = localTime(now, tz).date;
  const dayOfJob = (j: { createdAt: string }) => localTime(new Date(j.createdAt), tz).date;
  const since = (days: number) => addDays(today, -(days - 1));
  const in30 = jobs.filter((j) => dayOfJob(j) >= since(30));
  const live = in30.filter((j) => j.status !== "lost");
  const byService = new Map<string, { count: number; total: number }>();
  for (const j of live) {
    const s = byService.get(j.serviceName) ?? { count: 0, total: 0 };
    s.count++;
    s.total += j.estimateTotal;
    byService.set(j.serviceName, s);
  }
  const byLang = new Map<string, number>();
  for (const j of in30) byLang.set(j.lang, (byLang.get(j.lang) ?? 0) + 1);
  const days = Array.from({ length: 14 }, (_, i) => addDays(today, i - 13));
  return {
    currency: tenant.locale.currency,
    symbol: tenant.locale.currencySymbol,
    counts: {
      today: jobs.filter((j) => dayOfJob(j) === today).length,
      week: jobs.filter((j) => dayOfJob(j) >= since(7)).length,
      month: in30.length,
    },
    pipeline: live.reduce((sum, j) => sum + j.estimateTotal, 0),
    afterHours: { count: in30.filter((j) => j.afterHours).length, share: in30.length ? in30.filter((j) => j.afterHours).length / in30.length : 0 },
    won: in30.filter((j) => j.status === "booked" || j.status === "done").length,
    services: [...byService.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 6).map(([name, v]) => ({ name, ...v })),
    languages: [...byLang.entries()].sort((a, b) => b[1] - a[1]).map(([lang, count]) => ({ lang, count })),
    daily: days.map((d) => ({ date: d, count: jobs.filter((j) => dayOfJob(j) === d).length })),
    unanswered: groupUnanswered(unanswered.filter((u) => dayOfJob(u) >= since(30))),
  };
}

// ===== BAGIAN 3: Grouping unanswered questions =====
export function groupUnanswered(rows: UnansweredRecord[]) {
  const groups = new Map<string, { question: string; count: number; last: string; reason: UnansweredRecord["reason"] }>();
  for (const r of rows) {
    const key = normalize(r.question).slice(0, 80);
    const g = groups.get(key);
    if (g) {
      g.count++;
      if (r.createdAt > g.last) g.last = r.createdAt;
    } else {
      groups.set(key, { question: r.question, count: 1, last: r.createdAt, reason: r.reason });
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)).slice(0, 20);
}
