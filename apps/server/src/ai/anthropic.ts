/* ============================================================================
 * PETA FILE
 * FILE    : apps/server/src/ai/anthropic.ts
 * TUJUAN  : Klien kecil Anthropic Messages API lewat fetch biasa (tanpa
 *           SDK), plus pembaca JSON dari jawaban model. Kunci API hanya
 *           ada di server.
 * BAGIAN  : 1 Bentuk hasil  2 Klien  3 Membaca JSON dari teks model
 * KALAU DIMINTA MENGUBAH
 *   - Batas waktu panggilan (20 detik): BAGIAN 2 (TIMEOUT_MS)
 *   - Ganti model: .env (ANTHROPIC_MODEL), bukan di sini
 * ========================================================================== */

// ===== BAGIAN 1: Result =====
export interface Completion {
  text: string;
  stopReason: string;
  inputTokens: number;
  outputTokens: number;
}

export interface ModelClient {
  complete(input: { system: string; user: string; maxTokens: number; effort?: string }): Promise<Completion>;
}

export class ModelError extends Error {}

// ===== BAGIAN 2: Client =====
const API_URL = "https://api.anthropic.com/v1/messages";
const TIMEOUT_MS = 20_000;

export function createAnthropicClient(config: { apiKey: string; model: string }, fetchFn: typeof fetch = fetch): ModelClient {
  return {
    async complete({ system, user, maxTokens, effort }) {
      let res: Response;
      try {
        res = await fetchFn(API_URL, {
          method: "POST",
          headers: { "x-api-key": config.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          body: JSON.stringify({
            model: config.model,
            max_tokens: maxTokens,
            system,
            messages: [{ role: "user", content: user }],
            ...(effort && effort !== "default" ? { output_config: { effort } } : {}),
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (e) {
        throw new ModelError(`Could not reach the model API (${e instanceof Error ? e.name : String(e)})`);
      }
      if (!res.ok) throw new ModelError(`Model API error: HTTP ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`);
      const data = (await res.json().catch(() => undefined)) as
        | { content?: Array<{ type?: string; text?: string }>; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } }
        | undefined;
      if (!data || !Array.isArray(data.content)) throw new ModelError("The model API returned an unexpected shape");
      return {
        text: data.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join(""),
        stopReason: data.stop_reason ?? "unknown",
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
      };
    },
  };
}

/** Wraps a client so every call reports its tokens (for the daily budget). */
export function metered(client: ModelClient, onTokens: (n: number) => void): ModelClient {
  return {
    async complete(input) {
      const c = await client.complete(input);
      onTokens(c.inputTokens + c.outputTokens);
      return c;
    },
  };
}

// ===== BAGIAN 3: Reading JSON from the model's text =====
/** Takes the first {...} object in the text, even inside a code fence. Undefined when there is none. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}
