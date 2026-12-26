/**
 * One way to turn text into vectors. The knowledge build and the chat server use the same one, because a
 * question can only be matched against passages that were embedded by the same model.
 */
export interface Embedder {
  /** Name stored next to the vectors, so vectors from two different models are never mixed. */
  readonly model: string;
  /** Length of every vector. The database column is vector(384). */
  readonly dims: number;
  /** Embed text that is stored and searched (a chunk). */
  embedPassages(texts: string[]): Promise<number[][]>;
  /** Embed text that searches (a user question). */
  embedQuery(text: string): Promise<number[]>;
}

export const DB_VECTOR_DIMS = 384;
