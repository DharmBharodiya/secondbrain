import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lookup } from "node:dns/promises";
import { api, createUser, models } from "./helpers.js";
import { safeFetch } from "../src/integrations/fetcher.js";
import { enrichContent, reconcileEnrichment } from "../src/enrichment/handler.js";
import { Worker } from "../src/jobs/queue.js";
import { RetryLaterError } from "../src/jobs/retryLater.js";
vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
// These tests count and run enrichment jobs only.
vi.mock("../src/modules/search/embeddings.js", () => ({ scheduleEmbedding: vi.fn(), deleteEmbedding: vi.fn() }));
vi.mock("undici", () => ({ Agent: class { async destroy() {} } }));
const fetchMock = vi.fn<typeof fetch>();
const html = () => new Response("<title>Fetched</title>", { headers: { "content-type": "text/html" } });
const limited = (status: number, retryAfter?: string) => new Response(null, { status, headers: retryAfter === undefined ? {} : { "retry-after": retryAfter } });
// Cooldowns live for the process, so every test uses its own hostname.
let count = 0, host = "";
beforeEach(() => {
  host = `site-${++count}.example`;
  vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset().mockImplementation(async () => html());
  vi.mocked(lookup).mockReset().mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const failure = (url: string) => safeFetch(url).then(() => { throw new Error("Expected a rejection"); }, (error: unknown) => error as RetryLaterError);
function hold() {
  let release!: () => void;
  fetchMock.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(html()); }));
  return () => release();
}
async function item(link: string) {
  const { user } = await createUser(`user-${Math.random()}`);
  const content = await models.ContentModel.create({ userId: user._id, link, enrichment: { status: "pending", requestedAt: new Date() } });
  await reconcileEnrichment("enrich-content", { contentId: content._id.toString() });
  return content._id;
}
const newWorker = () => new Worker({ "enrich-content": enrichContent }, { random: () => 0, onSettled: reconcileEnrichment });

it("allows one in-flight fetch per hostname while other hosts proceed", async () => {
  const release = hold(); const first = safeFetch(`https://${host}/a`);
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  const busy = await failure(`https://${host.toUpperCase()}./b`);
  expect(busy).toBeInstanceOf(RetryLaterError); expect(busy).toMatchObject({ countAttempt: false }); expect(busy.delayMs).toBeGreaterThan(0);
  expect(fetchMock).toHaveBeenCalledOnce();
  await expect(safeFetch(`https://other-${host}/`)).resolves.toMatchObject({ contentType: "text/html" });
  release(); await first;
  await expect(safeFetch(`https://${host}/b`)).resolves.toBeTruthy();
});
it("releases the hostname after errors and between redirect hops", async () => {
  fetchMock.mockRejectedValueOnce(new Error("reset"));
  await expect(safeFetch(`https://${host}`)).rejects.toThrow(/Unable to fetch/);
  vi.mocked(lookup).mockRejectedValueOnce(new Error("dns"));
  await expect(safeFetch(`https://${host}`)).rejects.toThrow(/Unable to fetch/);
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "/next" } }));
  await expect(safeFetch(`https://${host}`)).resolves.toMatchObject({ url: `https://${host}/next` });
});
it("applies the limit to a redirect's target host too", async () => {
  const release = hold(); const first = safeFetch(`https://${host}/a`);
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: `https://${host}/b` } }));
  expect(await failure(`https://short-${host}`)).toMatchObject({ countAttempt: false }); expect(fetchMock).toHaveBeenCalledTimes(2);
  release(); await first;
});
it.each([
  [429, "120", 120000], [503, "120", 120000], [429, undefined, 300000], [503, "soon", 300000], [429, "0", 30000], [429, "9999999", 86400000],
  [503, new Date(Date.UTC(2030, 0, 1, 0, 10)).toUTCString(), 600000],
])("HTTP %s with Retry-After %s backs off for %s ms", async (status, header, delayMs) => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(Date.UTC(2030, 0, 1));
  fetchMock.mockResolvedValueOnce(limited(status, header));
  expect(await failure(`https://${host}/a`)).toMatchObject({ delayMs, countAttempt: true });
  // Other queued links on this host wait out the same cooldown without a request.
  vi.setSystemTime(Date.now() + 10000);
  expect(await failure(`https://${host}/b`)).toMatchObject({ delayMs: delayMs - 10000, countAttempt: false });
  expect(fetchMock).toHaveBeenCalledOnce();
  vi.setSystemTime(Date.now() + delayMs - 10000);
  await expect(safeFetch(`https://${host}/b`)).resolves.toBeTruthy();
});
it("does not back off for other HTTP errors", async () => {
  fetchMock.mockResolvedValueOnce(limited(500));
  expect(await failure(`https://${host}`)).toMatchObject({ code: "http_error" });
  await expect(safeFetch(`https://${host}`)).resolves.toBeTruthy();
});
it("the worker reschedules a rate-limited job by the site's delay, then completes it", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const id = await item(`https://${host}/a`), other = await item(`https://${host}/b`);
  // Default runAt values use the real clock, so step past them before claiming.
  const start = Date.now() + 5000; vi.setSystemTime(start);
  fetchMock.mockResolvedValueOnce(limited(429, "600"));
  const worker = newWorker(); await worker.runOnce(); await worker.runOnce();
  expect(fetchMock).toHaveBeenCalledOnce();
  const [first, second] = await models.JobModel.find().sort({ _id: 1 }).lean();
  expect(first).toMatchObject({ status: "queued", attempts: 1, lockedUntil: null, dedupeKey: `enrich:${id}` });
  expect(second).toMatchObject({ status: "queued", attempts: 0, lockedUntil: null, dedupeKey: `enrich:${other}` });
  for (const job of [first, second]) expect(job!.runAt.getTime() - start).toBeGreaterThanOrEqual(600000);
  expect((await models.ContentModel.findById(id))?.enrichment?.status).toBe("failed");
  expect((await models.ContentModel.findById(other))?.enrichment?.status).toBe("pending");
  expect(await worker.runOnce()).toBe(false);
  vi.setSystemTime(start + 700000); await worker.runOnce(); await worker.runOnce();
  for (const each of [id, other]) expect(await models.ContentModel.findById(each)).toMatchObject({ meta: { title: "Fetched" }, enrichment: { status: "done" } });
});
it("two workers never fetch the same host at once, and the deferred job keeps its attempts", async () => {
  await item(`https://${host}/a`); await item(`https://${host}/b`);
  const release = hold(); const running = newWorker().runOnce();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  await newWorker().runOnce(); expect(fetchMock).toHaveBeenCalledOnce();
  expect(await models.JobModel.findOne({ status: "queued" })).toMatchObject({ attempts: 0 });
  release(); await running;
});
it("gives up after five rate-limited attempts", async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); await item(`https://${host}/a`); vi.setSystemTime(Date.now() + 5000);
  fetchMock.mockImplementation(async () => limited(503)); const worker = newWorker();
  for (let attempt = 1; attempt <= 5; attempt++) { await worker.runOnce(); vi.setSystemTime(Date.now() + 400000); }
  expect(await models.JobModel.find()).toMatchObject([{ status: "failed", attempts: 5 }]); expect(fetchMock).toHaveBeenCalledTimes(5);
});
it("does not try the page when the provider's oEmbed host asks us to slow down", async () => {
  const id = await item("https://youtu.be/dQw4w9WgXcQ"); fetchMock.mockResolvedValueOnce(limited(429));
  await expect(enrichContent({ contentId: id.toString() })).rejects.toBeInstanceOf(RetryLaterError);
  expect(fetchMock).toHaveBeenCalledOnce();
});
it("an owner's refresh brings a job scheduled for later forward without duplicating it", async () => {
  const { user, token } = await createUser();
  const content = await models.ContentModel.create({ userId: user._id, link: `https://${host}/a` });
  await models.JobModel.create({ type: "enrich-content", payload: { contentId: content._id.toString() }, dedupeKey: `enrich:${content._id}`, runAt: new Date(Date.now() + 3600000) });
  await api.post(`/api/v1/content/${content._id}/enrich`).set("Authorization", token).expect(202);
  expect(await models.JobModel.countDocuments()).toBe(1);
  expect((await models.JobModel.findOne())!.runAt.getTime()).toBeLessThanOrEqual(Date.now());
});
