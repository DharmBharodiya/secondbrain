import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lookup } from "node:dns/promises";
import { safeFetch } from "../src/integrations/fetcher.js";
vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
const agents = vi.hoisted(() => [] as Array<{ connect: { lookup: (host: string, options: { all: boolean }, callback: (...args: unknown[]) => void) => void } }>);
vi.mock("undici", () => ({ Agent: class {
  constructor(options: typeof agents[number]) { agents.push(options); }
  async destroy() {}
} }));
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset();
  vi.mocked(lookup).mockReset().mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
  fetchMock.mockResolvedValue(new Response("<title>Safe</title>", { headers: { "content-type": "text/html; charset=utf-8" } }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
it.each(["http://127.0.0.1", "http://localhost", "http://10.0.0.1", "http://192.168.1.1", "http://169.254.169.254", "http://100.64.0.1", "http://224.0.0.1", "http://0.1.2.3", "http://[::1]", "http://[fc00::1]", "http://[fe80::1]", "http://[::ffff:8.8.8.8]", "http://2130706433", "http://user:pass@example.com", "https://example.com:8443", "file:///etc/passwd"])("blocks %s without fetching", async url => {
  await expect(safeFetch(url)).rejects.toThrow(); expect(fetchMock).not.toHaveBeenCalled();
});
it("blocks DNS answers containing private addresses", async () => {
  vi.mocked(lookup).mockResolvedValue([{ address: "10.1.2.3", family: 4 }] as never);
  await expect(safeFetch("https://public.example")).rejects.toThrow(); expect(fetchMock).not.toHaveBeenCalled();
});
it("pins the connector to the validated address, keeps Host/TLS hostname and sets the user agent", async () => {
  const result = await safeFetch("https://public.example/path");
  expect(result.text).toContain("Safe");
  expect(fetchMock).toHaveBeenCalledWith("https://public.example/path", expect.objectContaining({ redirect: "manual", dispatcher: expect.anything(), headers: expect.objectContaining({ "User-Agent": "ArchiveBot/1.0 (+https://secondbrain-mocha.vercel.app)" }) }));
  expect(lookup).toHaveBeenCalledOnce();
  const callback = vi.fn();
  vi.mocked(lookup).mockResolvedValue([{ address: "10.0.0.1", family: 4 }] as never);
  agents.at(-1)!.connect.lookup("public.example", { all: true }, callback);
  expect(callback).toHaveBeenCalledWith(null, [{ address: "93.184.216.34", family: 4 }]);
  expect(lookup).toHaveBeenCalledOnce();
});
it("revalidates redirects and rejects a public-to-private hop", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }));
  await expect(safeFetch("https://public.example")).rejects.toThrow(); expect(fetchMock).toHaveBeenCalledOnce();
});
it("allows three redirects but rejects a fourth", async () => {
  fetchMock.mockImplementation(async () => new Response(null, { status: 302, headers: { location: "/next" } }));
  await expect(safeFetch("https://public.example")).rejects.toThrow(/redirect/i); expect(fetchMock).toHaveBeenCalledTimes(4);
});
it.each(["application/octet-stream", "image/png"])("rejects response type %s", async contentType => {
  fetchMock.mockResolvedValue(new Response("no", { headers: { "content-type": contentType } }));
  await expect(safeFetch("https://public.example")).rejects.toThrow(/type/i);
});
it("aborts when streamed bytes exceed 2 MB", async () => {
  fetchMock.mockResolvedValue(new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { "content-type": "text/html" } }));
  await expect(safeFetch("https://public.example")).rejects.toThrow(/large/i);
  expect(fetchMock.mock.calls[0]![1]!.signal!.aborted).toBe(true);
});
it("times out a hanging fetch after five seconds", async () => {
  vi.useFakeTimers(); fetchMock.mockImplementation(() => new Promise(() => {}));
  const pending = expect(safeFetch("https://public.example")).rejects.toThrow(/timed out/i);
  await vi.advanceTimersByTimeAsync(5000); await pending;
});
it("times out DNS too, without making a fetch", async () => {
  vi.useFakeTimers(); vi.mocked(lookup).mockImplementation(() => new Promise(() => {}));
  const pending = expect(safeFetch("https://public.example")).rejects.toThrow(/timed out/i);
  await vi.advanceTimersByTimeAsync(5000); await pending; expect(fetchMock).not.toHaveBeenCalled();
});
it("follows exactly three safe redirects", async () => {
  for (let hop = 0; hop < 3; hop++) fetchMock.mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: `/hop-${hop}` } }));
  fetchMock.mockResolvedValueOnce(new Response('{"title":"Safe"}', { headers: { "content-type": "application/json" } }));
  expect((await safeFetch("https://public.example")).text).toContain("Safe");
  expect(fetchMock).toHaveBeenCalledTimes(4); expect(lookup).toHaveBeenCalledTimes(4);
});
it("rejects a mixed public/private DNS answer", async () => {
  vi.mocked(lookup).mockResolvedValue([{ address: "93.184.216.34", family: 4 }, { address: "192.168.1.1", family: 4 }] as never);
  await expect(safeFetch("https://public.example")).rejects.toThrow(); expect(fetchMock).not.toHaveBeenCalled();
});
it("times out a stalled response stream", async () => {
  vi.useFakeTimers();
  fetchMock.mockResolvedValue(new Response(new ReadableStream({ start() {}, cancel: () => new Promise(() => {}) }), { headers: { "content-type": "text/html" } }));
  const pending = expect(safeFetch("https://public.example")).rejects.toThrow(/timed out/i);
  await vi.advanceTimersByTimeAsync(5000); await pending;
});
