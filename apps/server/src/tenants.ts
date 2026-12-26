/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/tenants.ts
 * TUJUAN  : Memuat semua bisnis dari folder tenants/: memeriksa tenant.json,
 *           membangun basis pengetahuan masing-masing, dan menyiapkan
 *           versi config yang aman untuk browser (tanpa nama variabel
 *           rahasia).
 * BAGIAN  : 1 Satu bisnis yang sudah dimuat  2 Memuat semua bisnis
 *           3 Config publik untuk widget  4 Data halaman demo
 * KALAU DIMINTA MENGUBAH
 *   - Menambah bisnis baru: salin folder tenants/aircon, ganti isinya,
 *     restart server (kode ini tidak perlu diubah)
 *   - Apa yang boleh dilihat browser: BAGIAN 3
 * ========================================================================== */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { LANGS, parseTenant, pick, priceTag, type Lang, type Tenant } from "@frontdesk/core";
import type { Embedder } from "@frontdesk/embed";
import { parseFrontmatter, slugify } from "./knowledge/chunk";
import { buildIndex, type KnowledgeIndex } from "./knowledge/index";

// ===== BAGIAN 1: A loaded business =====
export interface LoadedTenant {
  tenant: Tenant;
  dir: string;
  knowledge: KnowledgeIndex;
}

export type Registry = Map<string, LoadedTenant>;

// ===== BAGIAN 2: Loading every business =====
export async function loadTenants(tenantsDir: string, embedder: Embedder, cacheDir: string, log: (m: string) => void = () => {}): Promise<Registry> {
  if (!existsSync(tenantsDir)) throw new Error(`Tenants folder not found: ${tenantsDir}`);
  const registry: Registry = new Map();
  for (const name of readdirSync(tenantsDir).sort()) {
    const dir = join(tenantsDir, name);
    const file = join(dir, "tenant.json");
    if (!statSync(dir).isDirectory() || !existsSync(file)) continue;
    let tenant: Tenant;
    try {
      tenant = parseTenant(JSON.parse(readFileSync(file, "utf8")));
    } catch (e) {
      throw new Error(`tenants/${name}/tenant.json is not valid: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (tenant.slug !== name) throw new Error(`tenants/${name}/tenant.json has slug "${tenant.slug}"; the folder and the slug must match`);
    const started = Date.now();
    const knowledge = await buildIndex(tenant, dir, embedder, cacheDir);
    log(`tenant ${tenant.slug}: ${knowledge.chunks.length} knowledge chunks (${Date.now() - started} ms)`);
    registry.set(tenant.slug, { tenant, dir, knowledge });
  }
  if (!registry.size) throw new Error(`No tenants found in ${tenantsDir}`);
  return registry;
}

// ===== BAGIAN 3: Public config for the widget =====
/** Everything the widget needs. Never includes notification or admin settings. */
export function publicConfig(t: Tenant) {
  return {
    slug: t.slug,
    name: t.name,
    demo: t.demo,
    vertical: t.vertical,
    brand: t.brand,
    contact: { whatsapp: t.contact.whatsapp, phone: t.contact.phone, area: t.contact.area, ...(t.contact.email ? { email: t.contact.email } : {}) },
    locale: t.locale,
    hours: t.hours,
    replyPromise: t.replyPromise,
    trust: t.trust,
    widget: t.widget,
    hasProblems: t.issues.length > 0,
    retentionDays: t.retentionDays,
  };
}
export type PublicConfig = ReturnType<typeof publicConfig>;

// ===== BAGIAN 4: Data for the demo website =====
export function siteData(loaded: LoadedTenant) {
  const { tenant: t, dir } = loaded;
  const kdir = join(dir, "knowledge");
  const pages = existsSync(kdir)
    ? readdirSync(kdir)
        .filter((f) => f.endsWith(".md"))
        .sort()
        .map((f) => {
          const { meta, body } = parseFrontmatter(readFileSync(join(kdir, f), "utf8"));
          const sections = body
            .split(/\n(?=##\s)/)
            .map((part) => {
              const m = /^##\s+(.+)\n([\s\S]*)$/.exec(part.trim());
              return m ? { id: slugify(m[1]!), heading: m[1]!.trim(), body: m[2]!.trim() } : null;
            })
            .filter((x): x is { id: string; heading: string; body: string } => x !== null);
          return { id: f.replace(/\.md$/, ""), title: meta.title ?? f, sections };
        })
    : [];
  const prices = Object.fromEntries(LANGS.map((lang: Lang) => [lang, t.services.map((s) => ({ id: s.id, name: pick(s.name, lang), description: pick(s.description, lang), price: priceTag(t, s, lang), popular: s.popular }))]));
  const issues = Object.fromEntries(LANGS.map((lang: Lang) => [lang, t.issues.map((i) => ({ id: i.id, label: pick(i.label, lang), likely: pick(i.likely, lang) }))]));
  const surcharges = t.modifiers.map((m) => ({ label: m.label, kind: m.kind, amount: m.amount }));
  return { config: publicConfig(t), pages, prices, issues, surcharges, tax: t.tax, areas: t.areas };
}
