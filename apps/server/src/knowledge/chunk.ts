/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/knowledge/chunk.ts
 * TUJUAN  : Mengubah file markdown bisnis (tenants/<slug>/knowledge/*.md)
 *           menjadi potongan (chunk) per judul ##, dan membuat potongan
 *           daftar harga langsung dari config, supaya harga di jawaban AI
 *           dan di mesin harga selalu sama (satu sumber).
 * BAGIAN  : 1 Bentuk chunk  2 Membaca frontmatter  3 Memotong per judul
 *           4 Chunk daftar harga dari config  5 Chunk masalah dan solusi
 * KALAU DIMINTA MENGUBAH
 *   - Panjang maksimum chunk (1200 huruf): BAGIAN 3 (MAX_CHARS)
 *   - Kalimat daftar harga: BAGIAN 4
 * ========================================================================== */
import { formatMoney, pick, priceTag, toCents, type Tenant } from "@frontdesk/core";

// ===== BAGIAN 1: Chunk shape =====
export interface Chunk {
  /** Stable id the model cites, e.g. "faq#how-often-should-i-service-my-aircon". */
  id: string;
  /** Page and section, shown as the source title. */
  title: string;
  url: string;
  text: string;
}

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "section";

// ===== BAGIAN 2: Frontmatter =====
export function parseFrontmatter(md: string): { meta: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(md);
  if (!m) return { meta: {}, body: md };
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta, body: md.slice(m[0].length) };
}

/** A url ending in "#..." gets one anchor per section; any other url is used as it is. */
function sectionUrl(base: string, heading: string): string {
  const hash = base.indexOf("#");
  return hash >= 0 ? `${base.slice(0, hash)}#${slugify(heading)}` : base;
}

// ===== BAGIAN 3: Splitting by ## headings =====
export const MAX_CHARS = 1200;

export function chunkMarkdown(fileId: string, md: string, fallbackUrl: string): Chunk[] {
  const { meta, body } = parseFrontmatter(md);
  const pageTitle = meta.title || fileId;
  const base = meta.url || fallbackUrl;
  const sections: Array<{ heading: string; lines: string[] }> = [];
  for (const line of body.split(/\r?\n/)) {
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) sections.push({ heading: h2[1]!.trim(), lines: [] });
    else if (/^#\s+/.test(line)) continue;
    else if (sections.length) sections[sections.length - 1]!.lines.push(line);
    else if (line.trim()) sections.push({ heading: pageTitle, lines: [line] });
  }
  const chunks: Chunk[] = [];
  for (const sec of sections) {
    const text = sec.lines.join("\n").trim();
    if (!text) continue;
    const parts = splitLong(text);
    parts.forEach((part, i) => {
      const id = `${fileId}#${slugify(sec.heading)}${parts.length > 1 ? `-${i + 1}` : ""}`;
      chunks.push({ id, title: `${pageTitle}: ${sec.heading}`, url: sectionUrl(base, sec.heading), text: `${sec.heading}\n${part}` });
    });
  }
  return chunks;
}

function splitLong(text: string): string[] {
  if (text.length <= MAX_CHARS) return [text];
  const out: string[] = [];
  let current = "";
  for (const para of text.split(/\n\s*\n/)) {
    if (current && current.length + para.length + 2 > MAX_CHARS) {
      out.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${para}` : para;
  }
  if (current) out.push(current);
  return out;
}

// ===== BAGIAN 4: Price list chunks, written from the config =====
export function priceChunks(tenant: Tenant): Chunk[] {
  const url = tenant.links.prices ?? tenant.links.website ?? "";
  const sym = tenant.locale.currencySymbol;
  const taxNote = tenant.tax.rate
    ? tenant.tax.included
      ? `Prices include ${Math.round(tenant.tax.rate * 1000) / 10}% ${tenant.tax.label}.`
      : `Prices are before ${Math.round(tenant.tax.rate * 1000) / 10}% ${tenant.tax.label}.`
    : "";
  const chunks: Chunk[] = tenant.services.map((s) => {
    const p = s.pricing;
    let price: string;
    if (p.type === "per_unit") {
      const unit = s.quantity ? pick(s.quantity.unit, "en") : "unit";
      price = p.tiers
        .map((tier, i) => {
          const next = p.tiers[i + 1];
          const range = next ? (next.from - 1 === tier.from ? `${tier.from}` : `${tier.from} to ${next.from - 1}`) : `${tier.from} or more`;
          return `${formatMoney(toCents(tier.price), sym)} per ${unit.replace(/s$/, "")} for ${range} ${unit}`;
        })
        .join("; ");
      if (p.minCharge) price += `; minimum charge ${formatMoney(toCents(p.minCharge), sym)}`;
    } else if (p.type === "fixed") {
      price = `${formatMoney(toCents(p.price), sym)} for the job`;
    } else if (p.type === "from") {
      price = `from ${formatMoney(toCents(p.price), sym)}. ${pick(p.note, "en")}`;
    } else {
      price = p.fee === 0 ? `free. ${pick(p.note, "en")}` : `visit fee ${formatMoney(toCents(p.fee), sym)}. ${pick(p.note, "en")}`;
    }
    const duration = s.durationMins ? ` Time on site: about ${s.durationMins} minutes${p.type === "per_unit" ? " per unit" : ""}.` : "";
    return {
      id: `prices#${s.id}`,
      title: `Price list: ${pick(s.name, "en")}`,
      url,
      text: `Price of ${pick(s.name, "en")}: ${price}. ${pick(s.description, "en")}${duration} ${taxNote}`.replace(/\.\./g, ".").trim(),
    };
  });
  if (tenant.modifiers.length) {
    const lines = tenant.modifiers.map((m) => {
      const amount = m.kind === "percent" ? `${m.amount}%` : `${formatMoney(toCents(m.amount), sym)}${m.kind === "per_unit" ? " per unit" : ""}`;
      return `${pick(m.label, "en")}: ${m.amount >= 0 ? "+" : ""}${amount}`;
    });
    chunks.push({ id: "prices#surcharges", title: "Price list: surcharges", url, text: `Surcharges added to the price: ${lines.join("; ")}. ${taxNote}` });
  }
  const summary = tenant.services.map((s) => `${pick(s.name, "en")} ${priceTag(tenant, s, "en")}`).join("; ");
  chunks.push({ id: "prices#overview", title: "Price list", url, text: `Price list overview: ${summary}. ${taxNote}` });
  return chunks;
}

// ===== BAGIAN 5: Problems and fixes =====
export function issueChunks(tenant: Tenant): Chunk[] {
  return tenant.issues.map((i) => ({
    id: `problems#${i.id}`,
    title: `Common problems: ${pick(i.label, "en")}`,
    url: tenant.links.website ?? "",
    text: `Problem: ${pick(i.label, "en")}. What it usually means: ${pick(i.likely, "en")} Services that fix it: ${i.recommend
      .map((id) => pick(tenant.services.find((s) => s.id === id)!.name, "en"))
      .join(", ")}.`,
  }));
}
