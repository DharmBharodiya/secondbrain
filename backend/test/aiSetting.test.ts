import { beforeEach, expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
import { embeddings } from "../src/config/embeddings.js";
import { model } from "../src/config/gemini.js";
import { enrichContent } from "../src/enrichment/handler.js";
import { safeFetch } from "../src/integrations/fetcher.js";
import { sweepEnrichment } from "../src/jobs/enrichmentSweep.js";
import { Worker } from "../src/jobs/queue.js";
import { embedContent, embedLibrary, purgeEmbeddings } from "../src/modules/search/embeddings.js";
import { encodeVector } from "../src/modules/search/vectors.js";
vi.mock("../src/integrations/fetcher.js", () => ({ safeFetch: vi.fn() }));
const embed = vi.mocked(embeddings.embed);
beforeEach(() => { embed.mockReset().mockImplementation(async texts => texts.map(() => new Float32Array([1, 0, 0]))); });
const jobs = (type: string) => models.JobModel.find({ type }).sort({ runAt: 1 }).lean();
const worker = () => new Worker({ "embed-content": payload => embedContent(payload, { spacingMs: 0 }), "embed-library": embedLibrary, "purge-embeddings": purgeEmbeddings });
async function owner(aiFeaturesEnabled?: boolean, name = "owner") {
  const { user, token } = await createUser(name);
  if (aiFeaturesEnabled !== undefined) await models.UserModel.updateOne({ _id: user._id }, { aiFeaturesEnabled });
  const call = (method: "get" | "post" | "put", path: string, body?: object) => api[method]("/api/v1" + path).set("Authorization", token).send(body);
  return { user, call, set: (enabled: unknown) => call("put", "/user/ai-features", { aiFeaturesEnabled: enabled }) };
}
async function embedded(userId: unknown, title: string) {
  const content = await models.ContentModel.create({ userId, title });
  await models.EmbeddingModel.create({ userId, contentId: content._id, model: "test-embedding", dims: 3, inputHash: "x", vector: encodeVector(new Float32Array([1, 0, 0])) });
  return content;
}

it("is on by default at signup, can be declined, and is on for accounts from before the setting", async () => {
  const signup = (username: string, extra: object = {}) => api.post("/api/v1/signup").send({ username, password: "synthetic-password", ...extra });
  await signup("default-user").expect(201); await signup("declined", { aiFeaturesEnabled: false }).expect(201);
  await signup("invalid", { aiFeaturesEnabled: "no" }).expect(400);
  const saved = Object.fromEntries((await models.UserModel.find().lean()).map(user => [user.username, user.aiFeaturesEnabled]));
  expect(saved).toEqual({ "default-user": true, declined: false });
  const { user, call } = await owner();
  await models.UserModel.collection.updateOne({ _id: user._id }, { $unset: { aiFeaturesEnabled: 1 } });
  expect((await call("get", "/user").expect(200)).body.user.aiFeaturesEnabled).toBe(true);
  await call("post", "/content", { title: "Note" }).expect(201); expect(await jobs("embed-content")).toHaveLength(1);
});
it("never enqueues or sends an opted-out user's items when they are created, edited or enriched", async () => {
  const { call } = await owner(false);
  await call("post", "/content", { title: "Note" }).expect(201);
  const note = (await models.ContentModel.findOne().lean())!;
  await call("put", `/content/${note._id}`, { title: "Edited", tags: ["t"] }).expect(200);
  await call("post", "/content", { link: "https://example.com/" }).expect(201);
  const linked = (await models.ContentModel.findOne({ link: "https://example.com/" }).lean())!;
  vi.mocked(safeFetch).mockResolvedValueOnce({ url: "https://example.com/", contentType: "text/html", text: "<title>Fetched</title>" });
  await enrichContent({ contentId: String(linked._id) });
  vi.mocked(safeFetch).mockRejectedValueOnce(new Error("offline"));
  await enrichContent({ contentId: String(linked._id) }).catch(() => {});
  expect(await models.JobModel.countDocuments({ type: "embed-content" })).toBe(0);
  // A job queued before the user opted out sends nothing either.
  await embedContent({ contentId: String(note._id) }, { spacingMs: 0 });
  expect(embed).not.toHaveBeenCalled();
});
it("removes the vector when the user opts out while an item is being embedded", async () => {
  const { user, set } = await owner();
  const content = await models.ContentModel.create({ userId: user._id, title: "Note" });
  embed.mockImplementationOnce(async () => { await set(false).expect(200); return [new Float32Array([1, 0, 0])]; });
  await embedContent({ contentId: String(content._id) }, { spacingMs: 0 });
  expect(await models.EmbeddingModel.countDocuments()).toBe(0);
});
it("turns search lexical at once, before the job deletes that user's embeddings only", async () => {
  const { user, call, set } = await owner(); const other = await owner(undefined, "other");
  await embedded(user._id, "Harbour"); await embedded(user._id, "Meaning only"); await embedded(other.user._id, "Harbour");
  const search = async (from = call) => (await from("get", "/content/search?q=harbour").expect(200)).body;
  expect(await search()).toMatchObject({ mode: "hybrid" }); expect((await search()).searchResults).toHaveLength(2);
  embed.mockClear();
  expect((await set(false).expect(200)).body).toMatchObject({ aiFeaturesEnabled: false });
  const result = await search();
  expect(result.mode).toBe("lexical"); expect(result.searchResults.map((item: { title: string }) => item.title)).toEqual(["Harbour"]);
  expect((await call("get", "/content/search?q=never seen before").expect(200)).body.mode).toBe("lexical");
  expect(embed).not.toHaveBeenCalled();
  expect(await models.EmbeddingModel.countDocuments({ userId: user._id })).toBe(2);
  await worker().runOnce();
  expect(await models.EmbeddingModel.countDocuments({ userId: user._id })).toBe(0);
  expect(await models.EmbeddingModel.countDocuments({ userId: other.user._id })).toBe(1);
  expect((await search(other.call)).mode).toBe("hybrid");
});
it("blocks chat with a pointer to Settings, without contacting the provider", async () => {
  const { user, call } = await owner(false);
  await models.ContentModel.create({ userId: user._id, title: "Sourdough" });
  const { body } = await call("post", "/chat-ai", { question: "sourdough" }).expect(403);
  expect(body.error.code).toBe("ai_unavailable"); expect(body.error.message).toContain("Settings");
  expect(model!.generateContent).not.toHaveBeenCalled();
});
it("enqueues staggered jobs for the user's items when turned back on", async () => {
  const { user, set } = await owner(false); const other = await owner(undefined, "other");
  const items = await models.ContentModel.create([{ userId: user._id, title: "A" }, { userId: user._id, title: "B" }, { userId: user._id, title: "Enriching" }, { userId: other.user._id, title: "Foreign" }]);
  await models.JobModel.create({ type: "enrich-content", payload: {}, dedupeKey: `enrich:${items[2]!._id}`, runAt: new Date(Date.now() + 3600000) });
  await set(true).expect(200); await worker().runOnce();
  const queued = await jobs("embed-content");
  expect(queued.map(job => job.payload)).toEqual(items.slice(0, 2).map(item => ({ contentId: String(item._id) })));
  expect(queued[1]!.runAt.getTime() - queued[0]!.runAt.getTime()).toBe(3000);
});
it("follows the latest choice when jobs from earlier choices run late", async () => {
  const { user, set } = await owner(); await embedded(user._id, "Kept");
  await set(false).expect(200); await set(true).expect(200);
  await purgeEmbeddings({ userId: String(user._id) }); expect(await models.EmbeddingModel.countDocuments()).toBe(1);
  await set(false).expect(200); await embedLibrary({ userId: String(user._id) });
  expect(await jobs("embed-content")).toEqual([]);
});
it("limits turning AI features on, but never turning them off", async () => {
  const { call, set } = await owner();
  for (let i = 0; i < 10; i++) await set(true).expect(200);
  await set(true).expect(429);
  await set(false).expect(200);
  expect((await call("get", "/user").expect(200)).body.user.aiFeaturesEnabled).toBe(false);
  await set("false").expect(429);
  await api.put("/api/v1/user/ai-features").send({ aiFeaturesEnabled: false }).expect(401);
});
it("removes a deleted account's embeddings, even when a job is still running, and keeps everyone else's", async () => {
  const { user } = await owner(); const other = await owner(undefined, "other");
  const running = await models.ContentModel.create({ userId: user._id, title: "Running" });
  await embedded(user._id, "Stored"); await embedded(other.user._id, "Kept");
  embed.mockImplementationOnce(async () => { await models.UserModel.deleteOne({ _id: user._id }); return [new Float32Array([1, 0, 0])]; });
  await embedContent({ contentId: String(running._id) }, { spacingMs: 0 });
  expect(await models.EmbeddingModel.countDocuments({ contentId: running._id })).toBe(0);
  await sweepEnrichment({});
  expect((await models.EmbeddingModel.find().lean()).map(row => String(row.userId))).toEqual([String(other.user._id)]);
});
