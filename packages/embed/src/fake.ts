import { l2normalize } from "./math.js";
import { DB_VECTOR_DIMS, type Embedder } from "./types.js";

function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function vectorOf(text: string): number[] {
  const v = new Array<number>(DB_VECTOR_DIMS).fill(0);
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}$]+/u)) {
    if (word) v[hash(word) % DB_VECTOR_DIMS]! += 1;
  }
  return l2normalize(v);
}

export const FAKE_MODEL = "fake-hash-384";

export function createFakeEmbedder(): Embedder {
  return {
    model: FAKE_MODEL,
    dims: DB_VECTOR_DIMS,
    embedPassages: async (texts) => texts.map(vectorOf),
    embedQuery: async (text) => vectorOf(text),
  };
}
