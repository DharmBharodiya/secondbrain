import { GoogleGenerativeAI, GoogleGenerativeAIAbortError, TaskType, type EmbedContentRequest } from "@google/generative-ai";

export type EmbeddingTask = "document" | "query";
export type EmbeddingFailure = "missing_key" | "circuit_open" | "rate_limited" | "provider_busy" | "timeout" | "network" | "rejected" | "invalid_response";
// Carries only a category: provider messages can repeat request details.
export class EmbeddingError extends Error {
  constructor(public readonly reason: EmbeddingFailure) { super(`Embedding request failed: ${reason}`); this.name = "EmbeddingError"; }
}
export interface EmbeddingClient {
  readonly model: string;
  readonly dims: number;
  embed(texts: string[], options: { taskType: EmbeddingTask }): Promise<Float32Array[]>;
}
interface Config {
  apiKey: string | undefined; model: string; dims: number;
  now?: () => number; random?: () => number; sleep?: (ms: number) => Promise<void>;
}

// A person is waiting for a query, so it gives up early. Document jobs can wait.
const limits = { query: { timeoutMs: 3000, retries: 1 }, document: { timeoutMs: 15000, retries: 3 } };
const batchSize = 100;
const failuresToOpen = 5;
const openMs = 60000;

// gemini-embedding-001 takes a taskType field. Later models ignore it and expect the task in the text.
function toRequest(model: string, dims: number, text: string, taskType: EmbeddingTask) {
  const usesField = model === "gemini-embedding-001";
  const input = usesField ? text : taskType === "query" ? `task: search result | query: ${text}` : `title: none | text: ${text}`;
  // The SDK types predate outputDimensionality, but it sends request fields through unchanged.
  const request: EmbedContentRequest & { outputDimensionality: number } = {
    content: { role: "user", parts: [{ text: input }] }, outputDimensionality: dims,
    ...(usesField ? { taskType: taskType === "query" ? TaskType.RETRIEVAL_QUERY : TaskType.RETRIEVAL_DOCUMENT } : {}),
  };
  return request;
}
function normalize(values: unknown, dims: number) {
  if (!Array.isArray(values) || values.length !== dims || !values.every(Number.isFinite)) throw new EmbeddingError("invalid_response");
  const norm = Math.hypot(...values as number[]);
  if (!norm) throw new EmbeddingError("invalid_response");
  return Float32Array.from(values as number[], value => value / norm);
}
function classify(error: unknown): EmbeddingError {
  if (error instanceof EmbeddingError) return error;
  const { status } = (error ?? {}) as { status?: unknown };
  if (status === 429) return new EmbeddingError("rate_limited");
  if (status === 503) return new EmbeddingError("provider_busy");
  if (typeof status === "number") return new EmbeddingError("rejected");
  return new EmbeddingError(error instanceof GoogleGenerativeAIAbortError ? "timeout" : "network");
}

export function createEmbeddingClient({ apiKey, model, dims, now = Date.now, random = Math.random, sleep = ms => new Promise(done => setTimeout(done, ms)) }: Config): EmbeddingClient {
  const provider = apiKey ? new GoogleGenerativeAI(apiKey).getGenerativeModel({ model }) : undefined;
  let failures = 0, openUntil = 0;
  async function send(texts: string[], taskType: EmbeddingTask) {
    if (!provider) throw new EmbeddingError("missing_key");
    if (now() < openUntil) throw new EmbeddingError("circuit_open");
    // After the pause one request probes the provider; others keep failing fast until it succeeds.
    if (failures >= failuresToOpen) openUntil = now() + openMs;
    const { timeoutMs, retries } = limits[taskType];
    const requests = texts.map(text => toRequest(model, dims, text, taskType));
    for (let attempt = 0; ; attempt++) {
      try {
        const { embeddings } = await provider.batchEmbedContents({ requests }, { timeout: timeoutMs });
        if (embeddings?.length !== texts.length) throw new EmbeddingError("invalid_response");
        const vectors = embeddings.map(item => normalize(item.values, dims));
        failures = 0; openUntil = 0;
        return vectors;
      } catch (error) {
        const failure = classify(error);
        if (attempt < retries && (failure.reason === "rate_limited" || failure.reason === "provider_busy")) {
          const base = 500 * 2 ** attempt;
          await sleep(base / 2 + random() * base);
          continue;
        }
        if (++failures >= failuresToOpen) openUntil = now() + openMs;
        throw failure;
      }
    }
  }
  return {
    model, dims,
    async embed(texts, { taskType }) {
      const vectors: Float32Array[] = [];
      for (let start = 0; start < texts.length; start += batchSize) vectors.push(...await send(texts.slice(start, start + batchSize), taskType));
      return vectors;
    },
  };
}
