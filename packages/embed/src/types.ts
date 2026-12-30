export interface Embedder {
  readonly model: string;
  readonly dims: number;
  embedPassages(texts: string[]): Promise<number[][]>;
  embedQuery(text: string): Promise<number[]>;
}

export const DB_VECTOR_DIMS = 384;
