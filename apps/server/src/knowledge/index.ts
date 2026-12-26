/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/knowledge/index.ts
 * TUJUAN  : Basis pengetahuan satu bisnis di memori: membaca file
 *           markdown, membuat vektor (dengan cache di disk supaya restart
 *           cepat), lalu mencari dengan dua cara (makna dan kata) yang
 *           digabung. Tanpa database: cukup untuk ratusan potongan.
 * BAGIAN  : 1 Bentuk hasil cari  2 Kata kunci (BM25 kecil)  3 Cache vektor
 *           4 Membangun indeks  5 Mencari dan menggabung (RRF)
 * KALAU DIMINTA MENGUBAH
 *   - Jumlah potongan yang dikirim ke AI (5): BAGIAN 5 (TOP_K)
 *   - Bobot pencarian makna vs kata: BAGIAN 5 (RRF_K)
 * ========================================================================== */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Tenant } from "@frontdesk/core";
import { cosine, type Embedder } from "@frontdesk/embed";
import { chunkMarkdown, issueChunks, priceChunks, type Chunk } from "./chunk";

// ===== BAGIAN 1: Search result =====
export interface Hit {
  chunk: Chunk;
  score: number;
}

export interface KnowledgeIndex {
  readonly chunks: Chunk[];
  search(queries: string[], topK?: number): Promise<Hit[]>;
  byId(id: string): Chunk | undefined;
}

// ===== BAGIAN 2: Keyword scoring (a small BM25) =====
const STOP = new Set("a an the is are do does i my me you your we our of to in on for and or it this that be can how what when with at as by from".split(" "));
export function tokens(text: string): string[] {
  const lower = text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
  const words = lower.split(/[^\p{L}\p{N}$]+/u).filter((w) => w && !STOP.has(w));
  // Chinese has no spaces: use pairs of characters as words.
  const cjk = [...lower.matchAll(/[㐀-鿿]+/g)].flatMap((m) => {
    const s = m[0];
    return s.length === 1 ? [s] : Array.from({ length: s.length - 1 }, (_, i) => s.slice(i, i + 2));
  });
  return [...words.map((w) => (w.length > 4 ? w.replace(/(ing|es|s)$/, "") : w)), ...cjk];
}

function bm25(chunks: Chunk[]) {
  const docs = chunks.map((c) => tokens(`${c.title} ${c.text}`));
  const avg = docs.reduce((s, d) => s + d.length, 0) / Math.max(1, docs.length);
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  return (query: string) => {
    const q = new Set(tokens(query));
    return docs.map((d) => {
      let score = 0;
      for (const w of q) {
        const tf = d.filter((x) => x === w).length;
        if (!tf) continue;
        const idf = Math.log(1 + (docs.length - (df.get(w) ?? 0) + 0.5) / ((df.get(w) ?? 0) + 0.5));
        score += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (d.length / avg)));
      }
      return score;
    });
  };
}

// ===== BAGIAN 3: Vector cache =====
const hashOf = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 24);

function readCache(file: string): Record<string, number[]> {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, number[]>) : {};
  } catch {
    return {};
  }
}

// ===== BAGIAN 4: Building the index =====
export function loadChunks(tenant: Tenant, tenantDir: string): Chunk[] {
  const dir = join(tenantDir, "knowledge");
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".md")).sort() : [];
  const fromFiles = files.flatMap((f) => chunkMarkdown(f.replace(/\.md$/, ""), readFileSync(join(dir, f), "utf8"), tenant.links.website ?? ""));
  return [...priceChunks(tenant), ...issueChunks(tenant), ...fromFiles];
}

export async function buildIndex(tenant: Tenant, tenantDir: string, embedder: Embedder, cacheDir: string): Promise<KnowledgeIndex> {
  const chunks = loadChunks(tenant, tenantDir);
  const cacheFile = join(cacheDir, `${tenant.slug}.${embedder.model.replace(/[^\w.-]+/g, "_")}.json`);
  const cache = readCache(cacheFile);
  const keys = chunks.map((c) => hashOf(`${c.title}\n${c.text}`));
  const missing = chunks.filter((_, i) => !cache[keys[i]!]);
  if (missing.length) {
    const vectors = await embedder.embedPassages(missing.map((c) => `${c.title}\n${c.text}`));
    missing.forEach((c, i) => (cache[hashOf(`${c.title}\n${c.text}`)] = vectors[i]!));
    // Keep only vectors still in use, so the file does not grow forever.
    const fresh = Object.fromEntries(keys.map((k) => [k, cache[k]!]));
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cacheFile, JSON.stringify(fresh));
  }
  const vectors = keys.map((k) => cache[k]!);
  const keyword = bm25(chunks);
  const byId = new Map(chunks.map((c) => [c.id, c]));

  return {
    chunks,
    byId: (id) => byId.get(id),

    // ===== BAGIAN 5: Searching and merging (RRF) =====
    async search(queries, topK = TOP_K) {
      const unique = [...new Set(queries.map((q) => q.trim()).filter(Boolean))];
      const fused = new Map<number, number>();
      const add = (ranking: number[]) => ranking.forEach((idx, rank) => fused.set(idx, (fused.get(idx) ?? 0) + 1 / (RRF_K + rank + 1)));
      for (const q of unique) {
        const qv = await embedder.embedQuery(q);
        const sims = vectors.map((v) => cosine(qv, v));
        add(rank(sims).slice(0, 12));
        const kw = keyword(q);
        add(rank(kw).filter((i) => kw[i]! > 0).slice(0, 12));
      }
      return [...fused.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, topK)
        .map(([i, score]) => ({ chunk: chunks[i]!, score }));
    },
  };
}

export const TOP_K = 6;
const RRF_K = 60;

function rank(scores: number[]): number[] {
  return scores.map((s, i) => [s, i] as const).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
}
