/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/store/stores.ts
 * TUJUAN  : Tiga cara menyimpan job dan log: FILE (bawaan, satu file per
 *           bisnis di folder data/), SUPABASE (tabel fd_jobs dan
 *           fd_unanswered lewat PostgREST), dan MEMORI (untuk tes).
 * BAGIAN  : 1 Memori  2 File (JSON per baris)  3 Supabase  4 Pemilih
 * KALAU DIMINTA MENGUBAH
 *   - Pindah ke Supabase: .env STORE=supabase, lalu jalankan
 *     db/migrations/001_frontdesk.sql di Supabase SQL Editor
 *   - Lokasi file data: .env DATA_DIR
 * ========================================================================== */
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { JobRecord, Store, UnansweredRecord } from "./types";

const newestFirst = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt);

// ===== BAGIAN 1: Memory =====
export function createMemoryStore(): Store {
  const jobs: JobRecord[] = [];
  const unanswered: UnansweredRecord[] = [];
  return {
    kind: "memory",
    async addJob(job) {
      jobs.push(structuredClone(job));
    },
    async listJobs(tenant, limit = 200) {
      return jobs.filter((j) => j.tenant === tenant).sort(newestFirst).slice(0, limit).map((j) => structuredClone(j));
    },
    async updateJob(tenant, ref, patch) {
      const job = jobs.find((j) => j.tenant === tenant && j.ref === ref);
      if (!job) return undefined;
      Object.assign(job, patch);
      return structuredClone(job);
    },
    async addUnanswered(entry) {
      unanswered.push({ ...entry });
    },
    async listUnanswered(tenant, limit = 200) {
      return unanswered.filter((u) => u.tenant === tenant).sort(newestFirst).slice(0, limit);
    },
    async purge(tenant, before) {
      const keepJob = (j: JobRecord) => j.tenant !== tenant || j.createdAt >= before;
      const keepQ = (u: UnansweredRecord) => u.tenant !== tenant || u.createdAt >= before;
      const result = { jobs: jobs.filter((j) => !keepJob(j)).length, unanswered: unanswered.filter((u) => !keepQ(u)).length };
      jobs.splice(0, jobs.length, ...jobs.filter(keepJob));
      unanswered.splice(0, unanswered.length, ...unanswered.filter(keepQ));
      return result;
    },
  };
}

// ===== BAGIAN 2: Files (one JSON object per line) =====
export function createFileStore(dataDir: string): Store {
  // One write at a time per file, so two bookings never interleave.
  const queues = new Map<string, Promise<unknown>>();
  const serial = <T>(file: string, task: () => Promise<T>): Promise<T> => {
    const prev = queues.get(file) ?? Promise.resolve();
    const next = prev.then(task, task);
    queues.set(file, next.catch(() => undefined));
    return next;
  };
  const fileOf = (tenant: string, name: string) => join(dataDir, tenant.replace(/[^a-z0-9-]/g, ""), `${name}.jsonl`);
  async function readAll<T>(file: string): Promise<T[]> {
    if (!existsSync(file)) return [];
    const out: T[] = [];
    for (const line of (await readFile(file, "utf8")).split("\n")) {
      if (!line.trim()) continue;
      try {
        out.push(JSON.parse(line) as T);
      } catch {
        // A half-written line (power cut) is skipped instead of breaking the dashboard.
      }
    }
    return out;
  }
  async function writeAll<T>(file: string, rows: T[]): Promise<void> {
    const tmp = `${file}.tmp`;
    await writeFile(tmp, rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""), { mode: 0o600 });
    await rename(tmp, file);
  }
  async function append(file: string, row: unknown): Promise<void> {
    await mkdir(join(file, ".."), { recursive: true, mode: 0o700 });
    await appendFile(file, `${JSON.stringify(row)}\n`, { mode: 0o600 });
  }
  return {
    kind: "file",
    addJob: (job) => serial(fileOf(job.tenant, "jobs"), () => append(fileOf(job.tenant, "jobs"), job)),
    async listJobs(tenant, limit = 200) {
      return (await readAll<JobRecord>(fileOf(tenant, "jobs"))).sort(newestFirst).slice(0, limit);
    },
    updateJob: (tenant, ref, patch) =>
      serial(fileOf(tenant, "jobs"), async () => {
        const file = fileOf(tenant, "jobs");
        const rows = await readAll<JobRecord>(file);
        const job = rows.find((j) => j.ref === ref);
        if (!job) return undefined;
        Object.assign(job, patch);
        await writeAll(file, rows);
        return job;
      }),
    addUnanswered: (entry) => serial(fileOf(entry.tenant, "unanswered"), () => append(fileOf(entry.tenant, "unanswered"), entry)),
    async listUnanswered(tenant, limit = 200) {
      return (await readAll<UnansweredRecord>(fileOf(tenant, "unanswered"))).sort(newestFirst).slice(0, limit);
    },
    async purge(tenant, before) {
      const purgeFile = <T extends { createdAt: string }>(name: string) =>
        serial(fileOf(tenant, name), async () => {
          const file = fileOf(tenant, name);
          const rows = await readAll<T>(file);
          const keep = rows.filter((r) => r.createdAt >= before);
          if (keep.length !== rows.length) await writeAll(file, keep);
          return rows.length - keep.length;
        });
      return { jobs: await purgeFile<JobRecord>("jobs"), unanswered: await purgeFile<UnansweredRecord>("unanswered") };
    },
  };
}

// ===== BAGIAN 3: Supabase (PostgREST) =====
export function createSupabaseStore(config: { url: string; key: string }, fetchFn: typeof fetch = fetch): Store {
  const headers = { apikey: config.key, authorization: `Bearer ${config.key}`, "content-type": "application/json" };
  async function call(path: string, init: RequestInit & { prefer?: string } = {}): Promise<Response> {
    const res = await fetchFn(`${config.url}/rest/v1/${path}`, {
      ...init,
      headers: { ...headers, ...(init.prefer ? { prefer: init.prefer } : {}) },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Supabase ${init.method ?? "GET"} ${path.split("?")[0]}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    return res;
  }
  const toRow = (j: JobRecord) => ({ ref: j.ref, tenant: j.tenant, created_at: j.createdAt, status: j.status, data: j });
  const fromRow = (r: { data: JobRecord; status: JobRecord["status"] }) => ({ ...r.data, status: r.status });
  const q = encodeURIComponent;
  return {
    kind: "supabase",
    async addJob(job) {
      await call("fd_jobs", { method: "POST", body: JSON.stringify(toRow(job)), prefer: "return=minimal" });
    },
    async listJobs(tenant, limit = 200) {
      const res = await call(`fd_jobs?tenant=eq.${q(tenant)}&select=data,status&order=created_at.desc&limit=${limit}`);
      return ((await res.json()) as Array<{ data: JobRecord; status: JobRecord["status"] }>).map(fromRow);
    },
    async updateJob(tenant, ref, patch) {
      const current = (await call(`fd_jobs?tenant=eq.${q(tenant)}&ref=eq.${q(ref)}&select=data,status`).then((r) => r.json())) as Array<{ data: JobRecord; status: JobRecord["status"] }>;
      if (!current[0]) return undefined;
      const next = { ...fromRow(current[0]), ...patch };
      await call(`fd_jobs?tenant=eq.${q(tenant)}&ref=eq.${q(ref)}`, { method: "PATCH", body: JSON.stringify({ status: next.status, data: next }), prefer: "return=minimal" });
      return next;
    },
    async addUnanswered(e) {
      await call("fd_unanswered", { method: "POST", body: JSON.stringify({ tenant: e.tenant, created_at: e.createdAt, question: e.question, reason: e.reason, lang: e.lang }), prefer: "return=minimal" });
    },
    async listUnanswered(tenant, limit = 200) {
      const res = await call(`fd_unanswered?tenant=eq.${q(tenant)}&select=tenant,created_at,question,reason,lang&order=created_at.desc&limit=${limit}`);
      return ((await res.json()) as Array<{ tenant: string; created_at: string; question: string; reason: UnansweredRecord["reason"]; lang: string }>).map((r) => ({
        tenant: r.tenant,
        createdAt: r.created_at,
        question: r.question,
        reason: r.reason,
        lang: r.lang,
      }));
    },
    async purge(tenant, before) {
      const del = async (table: string) => {
        const res = await call(`${table}?tenant=eq.${q(tenant)}&created_at=lt.${q(before)}`, { method: "DELETE", prefer: "return=representation" });
        return ((await res.json()) as unknown[]).length;
      };
      return { jobs: await del("fd_jobs"), unanswered: await del("fd_unanswered") };
    },
  };
}

// ===== BAGIAN 4: Choosing a store =====
export function createStore(kind: "file" | "supabase" | "memory", options: { dataDir: string; supabase?: { url: string; key: string } }): Store {
  if (kind === "memory") return createMemoryStore();
  if (kind === "supabase") return createSupabaseStore(options.supabase!);
  return createFileStore(options.dataDir);
}
