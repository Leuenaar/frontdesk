/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/jobs.ts
 * TUJUAN  : Menerima booking dari kartu kontak: memeriksa ulang semua
 *           pilihan, MENGHITUNG ULANG harga di server (harga dari browser
 *           tidak dipercaya), menyimpan job, memberi tahu pemilik, lalu
 *           membalas dengan kartu "Permintaan terkirim".
 * BAGIAN  : 1 Dependensi  2 Kartu hasil  3 Fungsi utama
 * KALAU DIMINTA MENGUBAH
 *   - Isi kartu "apa yang terjadi selanjutnya": BAGIAN 2
 * ========================================================================== */
import {
  customerWhatsappText,
  estimateFor,
  isComplete,
  isOpen,
  makeRef,
  nextOpening,
  pick,
  sanitizeIntake,
  summaryRows,
  t,
  whatsappUrl,
  type Block,
  type JobRequest,
  type Lang,
  type Tenant,
} from "@frontdesk/core";
import { notifyOwner, type NotifyDeps } from "./notify";
import type { JobRecord, Store } from "./store/types";

// ===== BAGIAN 1: Dependencies =====
export interface JobDeps {
  store: Store;
  notify: NotifyDeps;
  now?: () => Date;
  random?: () => number;
}

export class JobError extends Error {}

// ===== BAGIAN 2: The "request sent" card =====
function openingText(tenant: Tenant, lang: Lang, now: Date): string {
  const next = nextOpening(tenant, now);
  if (!next) return "";
  const day = next.inDays === 0 ? t(lang, "today") : next.inDays === 1 ? t(lang, "tomorrow") : t(lang, `day_${next.day}` as "day_0");
  return `${day} ${next.time}`;
}

export function jobBlock(tenant: Tenant, job: JobRecord, now: Date): Block {
  const lang = job.lang;
  const text = customerWhatsappText(tenant, job.intake, lang, { ref: job.ref, name: job.contact.name, ...(job.contact.note ? { note: job.contact.note } : {}) });
  return {
    type: "job",
    title: t(lang, "job_title"),
    ref: job.ref,
    refLabel: t(lang, "job_ref"),
    summary: summaryRows(tenant, job.intake, lang).map((r) => `${r.label}: ${r.value}`),
    nextTitle: t(lang, "job_next"),
    next: [pick(tenant.replyPromise, lang), t(lang, "job_next_2"), t(lang, "job_next_3")],
    whatsapp: { url: whatsappUrl(tenant.contact.whatsapp, text), label: t(lang, "job_whatsapp") },
    ...(job.afterHours && !tenant.demo ? { afterHours: t(lang, "job_after_hours", { when: openingText(tenant, lang, now) }) } : {}),
    ...(tenant.demo ? { demo: t(lang, "demo_job_note") } : {}),
  };
}

// ===== BAGIAN 3: Main function =====
export async function createJob(deps: JobDeps, tenant: Tenant, req: JobRequest): Promise<{ job: JobRecord; block: Block; notified: Promise<void> }> {
  const now = deps.now?.() ?? new Date();
  const intake = sanitizeIntake(tenant, req.intake, now);
  if (!isComplete(tenant, { ...intake, stage: "collect" })) throw new JobError("The booking is missing a choice. Please go back one step.");
  const lang: Lang = tenant.locale.languages.includes(req.lang) ? req.lang : tenant.locale.defaultLang;
  // The price is computed again here from the config; nothing the browser sends can change it.
  const est = estimateFor(tenant, intake, lang)!;
  const job: JobRecord = {
    ref: makeRef(tenant.refPrefix, deps.random),
    tenant: tenant.slug,
    createdAt: now.toISOString(),
    status: "new",
    afterHours: !isOpen(tenant, now),
    lang,
    intake: { ...intake, stage: "done" },
    serviceName: est.serviceName,
    summary: summaryRows(tenant, intake, tenant.locale.defaultLang).map((r) => `${r.label}: ${r.value}`),
    estimateTotal: est.total,
    estimateKind: est.kind,
    currency: est.currency,
    contact: {
      name: req.contact.name,
      phone: req.contact.phone,
      ...(req.contact.email ? { email: req.contact.email } : {}),
      preferred: req.contact.preferred,
      ...(req.contact.note ? { note: req.contact.note } : {}),
    },
    notify: {},
  };
  await deps.store.addJob(job);
  // Notifications run after the visitor already has the answer; their outcome is written to the job.
  const notified = notifyOwner(tenant, job, deps.notify)
    .then(async (result) => {
      if (Object.keys(result).length) await deps.store.updateJob(tenant.slug, job.ref, { notify: result });
      job.notify = result;
    })
    .catch((e) => deps.notify.log?.(`notify bookkeeping failed: ${e instanceof Error ? e.message : String(e)}`));
  return { job, block: jobBlock(tenant, job, now), notified };
}
