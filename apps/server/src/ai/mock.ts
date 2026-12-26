/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/ai/mock.ts
 * TUJUAN  : "Otak" tanpa AI untuk demo dan tes saat ANTHROPIC_API_KEY
 *           kosong. Memahami pesan dengan kata kunci, menjawab dengan
 *           mengutip potongan halaman yang paling cocok. Alur booking dan
 *           harga tetap bekerja penuh karena tidak bergantung pada AI.
 * BAGIAN  : 1 Kata kunci maksud  2 Menebak bahasa  3 Mengambil layanan,
 *           jumlah, waktu dari teks  4 Otak mock
 * KALAU DIMINTA MENGUBAH
 *   - Kata kunci maksud: BAGIAN 1
 * ========================================================================== */
import { LANGS, type Lang, type Tenant } from "@frontdesk/core";
import type { Brain, Intent, Slots } from "./brain";
import { tokens } from "../knowledge/index";

// ===== BAGIAN 1: Intent keywords =====
const KEYWORDS: Array<[Intent, RegExp]> = [
  ["human", /\b(human|person|real person|agent|staff|call me|call back|talk to|speak to|orang|manusia|telepon saya)\b|真人|人工|客服/i],
  ["small_talk", /^(hi|hello|hey|hai|halo|hallo|good (morning|afternoon|evening)|thanks?|thank you|terima kasih|you a bot|are you (a )?(bot|human|ai))\b|^(你好|谢谢|வணக்கம்)/i],
  ["book", /\b(book|booking|appointment|schedule|come over|send someone|tempah|pesan|jadwal|janji)\b|预约|预定|முன்பதிவு/i],
  ["price", /\b(quote|quotation|price for|cost for|how much (for|to|would)|estimate|berapa (harga|biaya)|sebut harga)\b|报价|多少钱|விலை/i],
];

// ===== BAGIAN 2: Guessing the language =====
function guessLang(message: string, uiLang: Lang): string {
  if (/[㐀-鿿]/.test(message)) return "zh";
  if (/[஀-௿]/.test(message)) return "ta";
  if (/\b(gimana|nggak|enggak|tidak bisa|bisa|kapan|biaya|saya mau)\b/i.test(message)) return "id";
  if (/\b(boleh|tak|berapa|harga|bila|tempah|saya nak)\b/i.test(message)) return uiLang === "id" ? "id" : "ms";
  return /^[\x00-\x7F]*$/.test(message) ? "en" : uiLang;
}

// ===== BAGIAN 3: Picking ids and numbers out of the text =====
const meaningful = (w: string) => w.length >= 4 || /[\u3400-\u9fff\u0B80-\u0BFF]/.test(w);

/** The item whose label shares the most meaningful words with the message (in any of its languages). */
function bestByWords<T extends { id: string }>(items: T[], labels: (x: T) => string[], text: string): { item: T; score: number } | undefined {
  const words = new Set(tokens(text).filter(meaningful));
  let best: { item: T; score: number } | undefined;
  for (const item of items) {
    const score = Math.max(0, ...labels(item).map((l) => new Set(tokens(l).filter((w) => meaningful(w) && words.has(w))).size));
    if (score > 0 && (!best || score > best.score)) best = { item, score };
  }
  return best;
}

function slotsFrom(tenant: Tenant, message: string): Slots {
  const out: Slots = {};
  const allLangs = (t: Partial<Record<Lang, string>>) => LANGS.map((l) => t[l]).filter((x): x is string => !!x);
  const issue = bestByWords(tenant.issues, (i) => allLangs(i.label), message);
  const service = bestByWords(tenant.services, (s) => allLangs(s.name), message);
  // A named service ("general servicing") beats a problem that merely shares a word with it.
  if (service && (!issue || service.score >= issue.score)) out.service = service.item.id;
  else if (issue) out.issue = issue.item.id;
  const qty = /(\d{1,4})\s*(units?|aircons?|taps?|points?|places?|rooms?|bathrooms?|ft|feet|sq ?ft|台|处|个|unit|buah|titik)/i.exec(message);
  if (qty) out.qty = Number(qty[1]);
  if (/\b(tonight|tonite|malam ini)\b|今晚/i.test(message)) {
    out.when = "asap";
    out.slot = "evening";
  } else if (/\b(asap|urgent|now|today|segera|sekarang|hari ini)\b|马上|今天/i.test(message)) out.when = "asap";
  else if (/\b(tomorrow|besok|esok)\b|明天/i.test(message)) out.when = "tomorrow";
  else if (/\b(weekend|saturday|sunday|sabtu|minggu|ahad)\b|周末/i.test(message)) out.when = "weekend";
  if (!out.slot) {
    if (/\b(morning|pagi)\b|上午/i.test(message)) out.slot = "morning";
    else if (/\b(afternoon|siang|tengah hari)\b|下午/i.test(message)) out.slot = "afternoon";
    else if (/\b(evening|night|malam)\b|晚上/i.test(message)) out.slot = "evening";
  }
  return out;
}

// ===== BAGIAN 4: The mock brain =====
export function createMockBrain(): Brain {
  return {
    mode: "mock",
    async understand({ tenant, message, uiLang }) {
      const slots = slotsFrom(tenant, message);
      let intent: Intent = "question";
      for (const [name, re] of KEYWORDS) {
        if (re.test(message)) {
          intent = name;
          break;
        }
      }
      if (intent === "question" && slots.issue && !/[?？]/.test(message)) intent = "problem";
      if (intent === "question" && slots.qty && slots.service) intent = "price";
      return { lang: guessLang(message, uiLang), query: message, intent, slots };
    },
    async answer({ message, hits }) {
      const q = new Set(tokens(message).filter((w) => w.length >= 3 || /[\u3400-\u9fff]/.test(w)));
      const scored = hits
        .map((h) => ({ h, overlap: new Set(tokens(`${h.chunk.title} ${h.chunk.text}`).filter((w) => q.has(w))).size }))
        .filter((x) => x.overlap >= Math.min(2, q.size))
        .sort((a, b) => b.overlap - a.overlap);
      const best = scored[0]?.h;
      if (!best || !q.size) return { found: false, text: "", used: [] };
      // Quote the first two sentences of the best section (no generation in mock mode).
      const body = best.chunk.text.split("\n").slice(1).join(" ").trim() || best.chunk.text;
      const sentences = body.match(/[^.!?。]+[.!?。]+/g) ?? [body];
      return { found: true, text: sentences.slice(0, 2).join(" ").trim(), used: [best.chunk.id] };
    },
  };
}

