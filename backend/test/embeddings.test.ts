import { beforeEach, expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
import { embeddings } from "../src/config/embeddings.js";
import { safeFetch } from "../src/integrations/fetcher.js";
import { EmbeddingError } from "../src/integrations/llm.js";
import { enrichContent } from "../src/enrichment/handler.js";
import { Worker } from "../src/jobs/queue.js";
import { DOCUMENT_TEXT_MAX, documentText } from "../src/modules/search/documentText.js";
import { embedContent, scheduleEmbedding } from "../src/modules/search/embeddings.js";
import { decodeVector } from "../src/modules/search/vectors.js";
vi.mock("../src/integrations/fetcher.js", async original => ({ ...await original<object>(), safeFetch: vi.fn() }));
const embed = vi.mocked(embeddings.embed);
const run = (contentId: unknown) => embedContent({ contentId: String(contentId) }, { spacingMs: 0 });
const jobs = () => models.JobModel.find({ type: "embed-content" }).sort({ _id: 1 }).lean();
beforeEach(() => { embed.mockReset().mockResolvedValue([new Float32Array([0.6, 0.8, 0])]); });
async function save(body: object) {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token).send(body).expect(201);
  const content = (await models.ContentModel.findOne().lean())!;
  return { token, content, edit: (change: object) => api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send(change).expect(200) };
}

it("builds document text in order, without repeating the title", () => {
  expect(documentText({ title: "", link: "https://example.com/x", intent: "try", why: "for Sunday", notes: "my notes", tagTitles: ["bread", "baking"],
    meta: { title: "Sourdough", description: "A guide", siteName: "Bakers" } })).toBe("Sourdough\nTo try\nfor Sunday\nmy notes\nA guide\nBakers\nbread, baking");
});
it("shortens long notes before it drops the description and tags", () => {
  const text = documentText({ title: "T", notes: "n".repeat(5000), meta: { description: "d".repeat(5000) }, tagTitles: ["kept"] });
  expect(text).toHaveLength(DOCUMENT_TEXT_MAX); expect(text).toMatch(/d{600}\nkept$/);
});
it("embeds a note on creation and stores the vector outside the content", async () => {
  const { content, token } = await save({ title: "Sourdough", notes: "Hydration", tags: ["bread"] });
  expect((await jobs())[0]?.payload).toEqual({ contentId: String(content._id) });
  await run(content._id);
  expect(embed).toHaveBeenCalledWith(["Sourdough\nHydration\nbread"], { taskType: "document" });
  const stored = (await models.EmbeddingModel.findOne().lean())!;
  expect(stored).toMatchObject({ userId: content.userId, contentId: content._id, model: "test-embedding", dims: 3, updatedAt: expect.any(Date) });
  expect([...decodeVector((stored.vector as unknown as { buffer: Uint8Array }).buffer)]).toEqual([expect.closeTo(0.6), expect.closeTo(0.8), 0]);
  const list = await api.get("/api/v1/content").set("Authorization", token).expect(200);
  expect(JSON.stringify(list.body)).not.toMatch(/tagNames|vector|inputHash/);
});
it.each([["done", async () => ({ url: "https://example.com/", contentType: "text/html", text: "<title>Fetched</title>" })],
  ["failed", async () => { throw new Error("offline"); }]] as const)("waits for a linked item's enrichment to be %s", async (_status, fetched) => {
  const { content } = await save({ link: "https://example.com/" });
  expect(await jobs()).toHaveLength(0);
  vi.mocked(safeFetch).mockImplementation(fetched);
  await enrichContent({ contentId: String(content._id) }).catch(() => {});
  expect(await jobs()).toHaveLength(1);
});
it("schedules only for edits that change the embedded text", async () => {
  const { edit } = await save({ title: "A" });
  await models.JobModel.deleteMany({});
  await edit({ sharing: "public" }); await edit({ type: "quote" });
  expect(await jobs()).toHaveLength(0);
  for (const change of [{ title: "B" }, { notes: "n" }, { why: "w" }, { intent: "try" }, { tags: ["t"] }]) {
    await models.JobModel.deleteMany({}); await edit(change); expect(await jobs()).toHaveLength(1);
  }
  await models.JobModel.deleteMany({}); await edit({ link: "https://example.com/" }); expect(await jobs()).toHaveLength(0);
  await models.JobModel.deleteMany({}); await edit({ link: "" }); expect(await jobs()).toHaveLength(1);
});
it("does not call the provider again while the text is unchanged", async () => {
  const { content, edit } = await save({ title: "A" });
  await run(content._id); await run(content._id); expect(embed).toHaveBeenCalledTimes(1);
  await edit({ title: "B" }); await run(content._id); expect(embed).toHaveBeenCalledTimes(2);
  expect(await models.EmbeddingModel.countDocuments()).toBe(1);
});
it("embeds again when the item changes during the request", async () => {
  const { content, edit } = await save({ title: "Old" });
  embed.mockImplementationOnce(async () => { await edit({ title: "New" }); return [new Float32Array([1, 0, 0])]; });
  await run(content._id);
  expect(embed.mock.calls.map(call => call[0])).toEqual([["Old"], ["New"]]);
});
it("queues a follow-up while a job runs, and brings a waiting job forward", async () => {
  const id = "a".repeat(24);
  await scheduleEmbedding(id); await models.JobModel.updateMany({}, { status: "running" });
  await scheduleEmbedding(id); await scheduleEmbedding(id);
  expect((await jobs()).map(job => job.dedupeKey)).toEqual([`embed:${id}`, `embed:${id}:next`]);
  await models.JobModel.updateMany({ status: "queued" }, { runAt: new Date(Date.now() + 3600000) });
  await scheduleEmbedding(id);
  expect((await jobs())[1]!.runAt.getTime()).toBeLessThanOrEqual(Date.now());
});
it("deletes the embedding with its content, even when deletion races the job", async () => {
  const { content, token } = await save({ title: "A" });
  const remove = () => api.delete(`/api/v1/content/${content._id}`).set("Authorization", token).expect(200);
  embed.mockImplementationOnce(async () => { await remove(); return [new Float32Array([1, 0, 0])]; });
  await run(content._id); expect(await models.EmbeddingModel.countDocuments()).toBe(0);
  const next = await models.ContentModel.create({ title: "B", userId: content.userId });
  await run(next._id); expect(await models.EmbeddingModel.countDocuments()).toBe(1);
  await api.delete(`/api/v1/content/${next._id}`).set("Authorization", token).expect(200);
  expect(await models.EmbeddingModel.countDocuments()).toBe(0);
});
it.each([["circuit_open", 0, 60000], ["rate_limited", 0, 300000], ["rejected", 1, 900000]] as const)("reschedules after %s", async (reason, attempts, delay) => {
  await save({ title: "A" });
  embed.mockRejectedValue(new EmbeddingError(reason));
  const start = Date.now();
  await new Worker({ "embed-content": payload => embedContent(payload, { spacingMs: 0 }) }).runOnce();
  const [job] = await jobs();
  expect(job).toMatchObject({ status: "queued", attempts }); expect(job!.runAt.getTime()).toBeGreaterThanOrEqual(start + delay);
});
it("leaves a gap between provider calls", async () => {
  const { user } = await createUser();
  const first = await models.ContentModel.create({ title: "A", userId: user._id }), second = await models.ContentModel.create({ title: "B", userId: user._id });
  const times: number[] = [];
  embed.mockImplementation(async () => { times.push(Date.now()); return [new Float32Array([1, 0, 0])]; });
  for (const item of [first, second]) await embedContent({ contentId: String(item._id) }, { spacingMs: 100 });
  expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(95);
});
it("defers jobs without a key at once, so they do not hold up other jobs", async () => {
  const { content } = await save({ title: "No key" });
  embed.mockRejectedValue(new EmbeddingError("missing_key"));
  // With spacing applied, the second job would wait a minute and time out.
  for (let i = 0; i < 2; i++) await expect(embedContent({ contentId: String(content._id) }, { spacingMs: 60000 })).rejects.toMatchObject({ delayMs: 3600000, countAttempt: false });
});
