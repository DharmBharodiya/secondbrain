import { GoogleGenerativeAI, GoogleGenerativeAIAbortError, TaskType, type EmbedContentRequest, type ResponseSchema } from "@google/generative-ai";
import type { Logger } from "pino";
import { getLogger } from "../logger.js";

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
interface Timing { now?: () => number; random?: () => number; sleep?: (ms: number) => Promise<void> }
interface Config extends Timing { apiKey: string | undefined; model: string; dims: number }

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

// Retries 429 and 503 with jitter, and stops calling a provider that keeps failing.
interface GuardOptions<E> { classify: (error: unknown) => E; circuitOpen: () => E; isOutage?: (failure: E) => boolean; retryTimeouts?: boolean }
function createGuard<E extends { reason: string }>({ now = Date.now, random = Math.random, sleep = ms => new Promise(done => setTimeout(done, ms)) }: Timing, { classify, circuitOpen, isOutage = () => true, retryTimeouts = false }: GuardOptions<E>) {
  let failures = 0, openUntil = 0;
  return async function guarded<T>(retries: number, request: () => Promise<T>): Promise<T> {
    if (now() < openUntil) throw circuitOpen();
    // After the pause one request probes the provider; others keep failing fast until it succeeds.
    if (failures >= failuresToOpen) openUntil = now() + openMs;
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await request();
        failures = 0; openUntil = 0;
        return result;
      } catch (error) {
        const failure = classify(error);
        if (attempt < retries && (failure.reason === "rate_limited" || failure.reason === "provider_busy" || (retryTimeouts && failure.reason === "timeout"))) {
          const base = 500 * 2 ** attempt;
          await sleep(base / 2 + random() * base);
          continue;
        }
        if (!isOutage(failure)) { failures = 0; openUntil = 0; }
        else if (++failures >= failuresToOpen) openUntil = now() + openMs;
        throw failure;
      }
    }
  };
}

export function createEmbeddingClient({ apiKey, model, dims, ...timing }: Config): EmbeddingClient {
  const provider = apiKey ? new GoogleGenerativeAI(apiKey).getGenerativeModel({ model }) : undefined;
  const guarded = createGuard(timing, { classify, circuitOpen: () => new EmbeddingError("circuit_open") });
  async function send(texts: string[], taskType: EmbeddingTask) {
    if (!provider) throw new EmbeddingError("missing_key");
    const { timeoutMs, retries } = limits[taskType];
    const requests = texts.map(text => toRequest(model, dims, text, taskType));
    return guarded(retries, async () => {
      const { embeddings } = await provider.batchEmbedContents({ requests }, { timeout: timeoutMs });
      if (embeddings?.length !== texts.length) throw new EmbeddingError("invalid_response");
      return embeddings.map(item => normalize(item.values, dims));
    });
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

export type TextFailure = "circuit_open" | "rate_limited" | "provider_busy" | "timeout" | "network" | "provider_error" | "rejected" | "invalid_response";
// Carries only a category, like EmbeddingError.
export class TextModelError extends Error {
  constructor(public readonly reason: TextFailure) { super(`Text generation failed: ${reason}`); this.name = "TextModelError"; }
}
export interface TextRequest {
  /** Names the call in logs, for example a prompt version. Never user content. */
  purpose: string;
  system: string; prompt: string;
  /** Gemini JSON mode: the reply is JSON in this shape. Callers must still validate it. */
  schema: ResponseSchema;
  maxOutputTokens: number; timeoutMs: number; retries: number;
  log?: Pick<Logger, "info" | "warn">;
}
export interface TextModel { readonly model: string; generate(request: TextRequest): Promise<string> }

function classifyText(error: unknown): TextModelError {
  if (error instanceof TextModelError) return error;
  const { status } = (error ?? {}) as { status?: unknown };
  if (status === 429) return new TextModelError("rate_limited");
  if (status === 503) return new TextModelError("provider_busy");
  if (typeof status === "number") return new TextModelError(status >= 500 ? "provider_error" : "rejected");
  return new TextModelError(error instanceof GoogleGenerativeAIAbortError ? "timeout" : "network");
}

export function createTextModel({ apiKey, model, ...timing }: Timing & { apiKey: string; model: string }): TextModel {
  const provider = new GoogleGenerativeAI(apiKey).getGenerativeModel({ model });
  const guarded = createGuard(timing, {
    classify: classifyText, circuitOpen: () => new TextModelError("circuit_open"), retryTimeouts: true,
    // One person's blocked or malformed request says nothing about the provider, so it must not cut off everyone.
    isOutage: ({ reason }) => reason !== "rejected" && reason !== "invalid_response",
  });
  return {
    model,
    async generate({ purpose, system, prompt, schema, maxOutputTokens, timeoutMs, retries, log = getLogger() }) {
      try {
        return await guarded(retries, async () => {
          const { response } = await provider.generateContent({
            systemInstruction: system, contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json", responseSchema: schema, maxOutputTokens },
          }, { timeout: timeoutMs });
          const counts = response.usageMetadata;
          // The logger redacts any key containing "token", so these names avoid it.
          log.info({ purpose, model, usage: { input: counts?.promptTokenCount ?? null, output: counts?.candidatesTokenCount ?? null, total: counts?.totalTokenCount ?? null } }, "Text generation completed");
          let text = "";
          // The SDK throws when the reply was blocked, with a message that can repeat content.
          try { text = response.text(); } catch { /* handled as an empty reply */ }
          if (!text) throw new TextModelError("invalid_response");
          return text;
        });
      } catch (error) {
        if (error instanceof TextModelError) log.warn({ purpose, model, reason: error.reason }, "Text generation failed");
        throw error;
      }
    },
  };
}
