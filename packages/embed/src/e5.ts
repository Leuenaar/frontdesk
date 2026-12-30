import { l2normalize } from "./math.js";
import { DB_VECTOR_DIMS, type Embedder } from "./types.js";

export const PASSAGE_PREFIX = "passage: ";
export const QUERY_PREFIX = "query: ";

export interface E5Options {
  model?: string;
  dtype?: "fp32" | "q8";
  cacheDir?: string;
  batchSize?: number;
}

type Extractor = (texts: string[], opts: { pooling: "mean"; normalize: boolean }) => Promise<{ tolist(): number[][] }>;

export function createE5Embedder(options: E5Options = {}): Embedder {
  const model = options.model ?? "Xenova/multilingual-e5-small";
  const dtype = options.dtype ?? "q8";
  const batchSize = options.batchSize ?? 16;
  let loading: Promise<Extractor> | undefined;

  const load = (): Promise<Extractor> => {
    loading ??= (async () => {
      const tf = await import("@huggingface/transformers");
      if (options.cacheDir) tf.env.cacheDir = options.cacheDir;
      return (await tf.pipeline("feature-extraction", model, { dtype })) as unknown as Extractor;
    })();
    return loading;
  };

  const run = async (inputs: string[]): Promise<number[][]> => {
    const extractor = await load();
    const out: number[][] = [];
    for (let i = 0; i < inputs.length; i += batchSize) {
      const res = await extractor(inputs.slice(i, i + batchSize), { pooling: "mean", normalize: true });
      for (const row of res.tolist()) {
        if (row.length !== DB_VECTOR_DIMS) throw new Error(`model returned ${row.length} dimensions, the database expects ${DB_VECTOR_DIMS}`);
        out.push(l2normalize(row));
      }
    }
    return out;
  };

  return {
    model: `${model}@${dtype}`,
    dims: DB_VECTOR_DIMS,
    embedPassages: (texts) => run(texts.map((t) => PASSAGE_PREFIX + t)),
    embedQuery: async (text) => (await run([QUERY_PREFIX + text]))[0]!,
  };
}
