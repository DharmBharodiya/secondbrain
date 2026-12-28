import { beforeEach, expect, it, vi } from "vitest";
import { SchemaType } from "@google/generative-ai";
import { createTextModel } from "../src/integrations/llm.js";
import { createLogger } from "../src/logger.js";
import { loadEnv } from "../src/config/env.js";

const fetchMock = vi.fn<typeof fetch>();
const reply = (text: string) => new Response(JSON.stringify({
  candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30, totalTokenCount: 150 },
}));
const blocked = () => new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY", blockReasonMessage: "private detail" } }));
const fail = (status: number) => new Response(JSON.stringify({ error: { message: "private provider detail" } }), { status });
let clock = 0, logged = "";
const sleep = vi.fn(async (_ms: number) => {});
const schema = { type: SchemaType.OBJECT as const, properties: { answer: { type: SchemaType.STRING as const } } };
const request = () => ({
  purpose: "test-v1", system: "private rules", prompt: "private question", schema, maxOutputTokens: 100, timeoutMs: 2000, retries: 2,
  log: createLogger({ environment: "production", stream: { write: line => { logged += line; } } }),
});
const client = () => createTextModel({ apiKey: "synthetic", model: "gemini-test", now: () => clock, random: () => 0.5, sleep });
beforeEach(() => { clock = 1000; logged = ""; fetchMock.mockReset(); sleep.mockClear(); vi.stubGlobal("fetch", fetchMock); });

it("asks for JSON in the given schema, with the rules apart from the prompt", async () => {
  fetchMock.mockResolvedValueOnce(reply('{"answer":"yes"}'));
  expect(await client().generate(request())).toBe('{"answer":"yes"}');
  const [url, init] = fetchMock.mock.calls[0]!;
  expect(String(url)).toContain("models/gemini-test:generateContent");
  expect(JSON.parse(String(init!.body))).toMatchObject({
    systemInstruction: { role: "system", parts: [{ text: "private rules" }] },
    contents: [{ role: "user", parts: [{ text: "private question" }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: schema, maxOutputTokens: 100 },
  });
});
it("logs token usage for each request, and no content", async () => {
  fetchMock.mockResolvedValueOnce(reply("private answer")).mockResolvedValueOnce(fail(400));
  const model = client();
  await model.generate(request());
  await expect(model.generate(request())).rejects.toMatchObject({ reason: "rejected" });
  const [completed, failed] = logged.trim().split("\n").map(line => JSON.parse(line));
  expect(completed).toMatchObject({ purpose: "test-v1", model: "gemini-test", usage: { input: 120, output: 30, total: 150 } });
  expect(failed).toMatchObject({ level: 40, reason: "rejected" });
  expect(logged).not.toContain("private");
});
it.each([429, 503])("retries %i with jitter, up to the limit", async status => {
  fetchMock.mockImplementation(async () => fail(status));
  await expect(client().generate(request())).rejects.toMatchObject({ reason: status === 429 ? "rate_limited" : "provider_busy" });
  expect(sleep.mock.calls.flat()).toEqual([500, 1000]); expect(fetchMock).toHaveBeenCalledTimes(3);
});
it.each([[400, "rejected"], [404, "rejected"], [500, "provider_error"]])("does not retry %i or expose provider text", async (status, reason) => {
  fetchMock.mockResolvedValue(fail(status));
  await expect(client().generate(request())).rejects.toMatchObject({ reason, message: `Text generation failed: ${reason}` });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("tries a timed-out request once more when one retry is allowed", async () => {
  vi.useFakeTimers();
  try {
    fetchMock.mockImplementation((_url, init) => new Promise((_done, reject) => {
      init!.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const pending = expect(client().generate({ ...request(), retries: 1 })).rejects.toMatchObject({ reason: "timeout" });
    await vi.advanceTimersByTimeAsync(1999); expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2001); await pending;
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockImplementationOnce((_url, init) => new Promise((_done, reject) => {
      init!.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    })).mockResolvedValueOnce(reply("{}"));
    const recovered = client().generate({ ...request(), retries: 1 });
    await vi.advanceTimersByTimeAsync(2000); expect(await recovered).toBe("{}");
  } finally { vi.useRealTimers(); }
});
it("opens the circuit after five outages and probes again after a minute", async () => {
  fetchMock.mockRejectedValue(new TypeError("offline"));
  const model = client();
  for (let i = 0; i < 5; i++) await expect(model.generate(request())).rejects.toMatchObject({ reason: "network" });
  await expect(model.generate(request())).rejects.toMatchObject({ reason: "circuit_open" });
  expect(fetchMock).toHaveBeenCalledTimes(5);
  clock += 60000;
  fetchMock.mockImplementation(async () => reply("{}"));
  await model.generate(request()); await model.generate(request());
  expect(fetchMock).toHaveBeenCalledTimes(7);
});
it("does not let blocked or rejected requests open the circuit for everyone", async () => {
  const model = client();
  fetchMock.mockImplementation(async () => blocked());
  for (let i = 0; i < 6; i++) await expect(model.generate(request())).rejects.toMatchObject({ reason: "invalid_response" });
  fetchMock.mockImplementation(async () => fail(400));
  for (let i = 0; i < 6; i++) await expect(model.generate(request())).rejects.toMatchObject({ reason: "rejected" });
  fetchMock.mockImplementation(async () => reply("{}"));
  await expect(model.generate(request())).resolves.toBe("{}");
  expect(logged).not.toContain("private");
});
it("reads the model from ASK_MODEL and defaults to the old chat's model", () => {
  const { ASK_MODEL: _unset, ...source } = process.env;
  expect(loadEnv(source).ASK_MODEL).toBe("gemini-3.1-flash-lite-preview");
  expect(loadEnv({ ...source, ASK_MODEL: "gemini-other" }).ASK_MODEL).toBe("gemini-other");
  expect(() => loadEnv({ ...source, ASK_MODEL: "bad model/name" })).toThrow("ASK_MODEL");
});
