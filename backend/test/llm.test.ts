import { beforeEach, expect, it, vi } from "vitest";
import { createEmbeddingClient } from "../src/integrations/llm.js";

const fetchMock = vi.fn<typeof fetch>();
const ok = (...vectors: number[][]) => new Response(JSON.stringify({ embeddings: vectors.map(values => ({ values })) }));
const fail = (status: number) => new Response(JSON.stringify({ error: { message: "private provider detail" } }), { status });
let clock = 0;
const sleep = vi.fn(async (_ms: number) => {});
const client = (config: Partial<Parameters<typeof createEmbeddingClient>[0]> = {}) =>
  createEmbeddingClient({ apiKey: "synthetic", model: "gemini-embedding-2", dims: 2, now: () => clock, random: () => 0.5, sleep, ...config });
const body = (call = 0) => JSON.parse(String(fetchMock.mock.calls[call]![1]!.body)).requests;
beforeEach(() => { clock = 1000; fetchMock.mockReset(); sleep.mockClear(); vi.stubGlobal("fetch", fetchMock); });

it("puts the task in the text for current models and returns one unit vector per text", async () => {
  fetchMock.mockResolvedValueOnce(ok([3, 4], [0, 2])).mockResolvedValueOnce(ok([1, 0]));
  const embedder = client();
  const [first, second] = await embedder.embed(["a", "b"], { taskType: "document" });
  expect([...first!]).toEqual([expect.closeTo(0.6), expect.closeTo(0.8)]); expect([...second!]).toEqual([0, 1]);
  await embedder.embed(["q"], { taskType: "query" });
  expect(String(fetchMock.mock.calls[0]![0])).toContain("models/gemini-embedding-2:batchEmbedContents");
  expect(body()[0]).toEqual({ model: "models/gemini-embedding-2", outputDimensionality: 2, content: { role: "user", parts: [{ text: "title: none | text: a" }] } });
  expect(body(1)[0].content.parts[0].text).toBe("task: search result | query: q");
});
it("uses the taskType field for gemini-embedding-001", async () => {
  fetchMock.mockResolvedValue(ok([1, 0]));
  await client({ model: "gemini-embedding-001" }).embed(["q"], { taskType: "query" });
  expect(body()[0]).toMatchObject({ taskType: "RETRIEVAL_QUERY", content: { parts: [{ text: "q" }] } });
});
it("splits large inputs into batches of 100", async () => {
  fetchMock.mockImplementation(async (_url, init) => ok(...JSON.parse(String(init!.body)).requests.map(() => [1, 0])));
  expect(await client().embed(Array(201).fill("x"), { taskType: "document" })).toHaveLength(201);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
it.each([429, 503])("retries %i with jitter", async status => {
  fetchMock.mockResolvedValueOnce(fail(status)).mockResolvedValueOnce(fail(status)).mockResolvedValueOnce(ok([1, 0]));
  await client().embed(["a"], { taskType: "document" });
  expect(sleep.mock.calls.flat()).toEqual([500, 1000]);
});
it.each([[400, "rejected"], [401, "rejected"], [500, "rejected"]])("does not retry %i or expose provider text", async (status, reason) => {
  fetchMock.mockResolvedValue(fail(status));
  await expect(client().embed(["a"], { taskType: "document" })).rejects.toMatchObject({ reason, message: `Embedding request failed: ${reason}` });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("times out without retrying", async () => {
  vi.useFakeTimers();
  try {
    fetchMock.mockImplementation((_url, init) => new Promise((_done, reject) => {
      init!.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }));
    const pending = expect(client().embed(["a"], { taskType: "query" })).rejects.toMatchObject({ reason: "timeout" });
    await vi.advanceTimersByTimeAsync(3000); await pending;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); }
});
it("opens the circuit after five failures, then lets one probe through", async () => {
  fetchMock.mockRejectedValue(new TypeError("offline"));
  const embedder = client(), embed = () => embedder.embed(["a"], { taskType: "query" });
  for (let i = 0; i < 5; i++) await expect(embed()).rejects.toMatchObject({ reason: "network" });
  await expect(embed()).rejects.toMatchObject({ reason: "circuit_open" });
  expect(fetchMock).toHaveBeenCalledTimes(5);
  clock += 60000;
  let release!: (response: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise(done => { release = done; }));
  const probe = embed();
  await expect(embed()).rejects.toMatchObject({ reason: "circuit_open" });
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  release(ok([1, 0])); await probe;
  fetchMock.mockResolvedValue(ok([1, 0]));
  await embed(); expect(fetchMock).toHaveBeenCalledTimes(7);
});
it("rejects a missing key and malformed vectors", async () => {
  await expect(client({ apiKey: undefined }).embed(["a"], { taskType: "query" })).rejects.toMatchObject({ reason: "missing_key" });
  expect(fetchMock).not.toHaveBeenCalled();
  for (const response of [ok([1]), ok([0, 0]), ok(), ok([1, 0], [1, 0])]) {
    fetchMock.mockResolvedValueOnce(response);
    await expect(client().embed(["a"], { taskType: "query" })).rejects.toMatchObject({ reason: "invalid_response" });
  }
});
