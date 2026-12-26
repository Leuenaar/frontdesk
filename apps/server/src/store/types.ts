/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/store/types.ts
 * TUJUAN  : Bentuk data yang disimpan (job/booking dan pertanyaan yang
 *           tidak terjawab) dan kontrak penyimpanan. Ada tiga pilihan
 *           penyimpanan (file, Supabase, memori) dengan kontrak yang sama.
 * BAGIAN  : 1 Job  2 Pertanyaan tak terjawab  3 Kontrak penyimpanan
 *           4 Penyamaran data pribadi di log
 * KALAU DIMINTA MENGUBAH
 *   - Status job yang tersedia: BAGIAN 1 (JOB_STATUSES)
 *   - Pola data pribadi yang disamarkan: BAGIAN 4
 * ========================================================================== */
import type { Intake, Lang } from "@frontdesk/core";

// ===== BAGIAN 1: Jobs =====
export const JOB_STATUSES = ["new", "contacted", "booked", "done", "lost"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export interface JobRecord {
  ref: string;
  tenant: string;
  createdAt: string;
  status: JobStatus;
  afterHours: boolean;
  lang: Lang;
  intake: Intake;
  serviceName: string;
  /** The booking in the business's own language ("When: Sat, 31 Oct, Afternoon"), for the dashboard and exports. */
  summary: string[];
  /** In cents; for "from" and visit-fee services this is the starting amount. */
  estimateTotal: number;
  estimateKind: "exact" | "from" | "inspection";
  currency: string;
  contact: { name: string; phone: string; email?: string; preferred: "whatsapp" | "call"; note?: string };
  notify: Record<string, "sent" | "failed" | "off">;
}

// ===== BAGIAN 2: Unanswered questions =====
export interface UnansweredRecord {
  tenant: string;
  createdAt: string;
  question: string;
  reason: "not_found" | "out_of_scope";
  lang: string;
}

// ===== BAGIAN 3: Store contract =====
export interface Store {
  readonly kind: "file" | "supabase" | "memory";
  addJob(job: JobRecord): Promise<void>;
  listJobs(tenant: string, limit?: number): Promise<JobRecord[]>;
  updateJob(tenant: string, ref: string, patch: Partial<Pick<JobRecord, "status" | "notify">>): Promise<JobRecord | undefined>;
  addUnanswered(entry: UnansweredRecord): Promise<void>;
  listUnanswered(tenant: string, limit?: number): Promise<UnansweredRecord[]>;
  /** Deletes records created before the given time. Returns how many were deleted. */
  purge(tenant: string, before: string): Promise<{ jobs: number; unanswered: number }>;
}

// ===== BAGIAN 4: Masking personal data in logged questions =====
const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+/g;
const PHONE_LIKE = /(?<![\w$])\+?\(?\d[\d\s().-]{5,}\d(?!\w)/g;
const LONG_DIGITS = /\d{6,}/g;

export function maskPersonal(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(PHONE_LIKE, (m) => (m.replace(/\D/g, "").length >= 7 ? "[number]" : m))
    .replace(LONG_DIGITS, "[number]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}
