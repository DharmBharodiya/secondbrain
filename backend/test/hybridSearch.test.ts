import { beforeEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models } from "./helpers.js";
import { getLogger } from "../src/logger.js";
import { embeddings } from "../src/config/embeddings.js";
import { EmbeddingError } from "../src/integrations/llm.js";
import { embedContent } from "../src/modules/search/embeddings.js";
import { cachedQueryEmbedder } from "../src/modules/search/service.js";
import { BruteForceVectorIndex, vectorIndex } from "../src/modules/search/vectorIndex.js";
import { encodeVector } from "../src/modules/search/vectors.js";
const embed = vi.mocked(embeddings.embed);
const space = { model: "test-embedding", dims: 3 };
// The query "calm" points along the first axis. Each test uses its own query text, so the shared
// query cache never carries a vector from one test to the next.
const near = [1, 0, 0], close = [0.8, 0.6, 0], far = [0, 1, 0];
beforeEach(() => { embed.mockReset().mockImplementation(async texts => texts.map(() => new Float32Array(near))); });
type Item = Record<string, unknown> & { title: string };
async function add(userId: mongoose.Types.ObjectId, item: Item, vector?: number[], model = space.model) {
  const content = await models.ContentModel.create({ userId, createdAt: new Date("2024-01-01"), ...item });
  if (vector) await models.EmbeddingModel.create({ userId, contentId: content._id, model, dims: 3, inputHash: "x", vector: encodeVector(new Float32Array(vector)) });
  return content;
}
const searcher = (token: string) => async (q: string, params: object = {}) => {
  const { body } = await api.get("/api/v1/content/search").query({ q, ...params }).set("Authorization", token).expect(200);
  return { ...body, titles: body.searchResults.map((item: Item) => item.title), reasons: body.searchResults.map((item: { matchReasons: string[] }) => item.matchReasons) };
};

it("ranks agreement first and explains each match", async () => {
  const { user, token } = await createUser();
  await add(user._id, { title: "Meaning only" }, near);
  await add(user._id, { title: "Harbour both", notes: "a quiet harbour" }, close);
  await add(user._id, { title: "Tagged", tags: [(await models.TagModel.create({ title: "harbours" }))._id], tagNames: ["harbours"] }, far);
  const result = await searcher(token)("harbour");
  expect(result.mode).toBe("hybrid"); expect(result.nextCursor).toBeNull();
  expect(result.titles[0]).toBe("Harbour both"); expect(result.reasons[0]).toEqual(["title", "notes", "meaning"]);
  expect(Object.fromEntries(result.titles.map((title: string, i: number) => [title, result.reasons[i]]))).toMatchObject({ "Meaning only": ["meaning"], Tagged: ["tag"] });
  expect(embed).toHaveBeenCalledWith(["harbour"], { taskType: "query" });
});
it("drops weak matches and vectors from another model", async () => {
  const { user, token } = await createUser();
  await add(user._id, { title: "Weak" }, far); await add(user._id, { title: "Other model" }, near, "old-model");
  expect(await searcher(token)("unmatched")).toMatchObject({ titles: [], mode: "hybrid" });
});
it("never reads or returns another user's vectors", async () => {
  const { user, token } = await createUser(); const other = await createUser("other");
  await add(user._id, { title: "Mine" }, close); const foreign = await add(other.user._id, { title: "Theirs" }, near);
  // Even an embedding filed under the wrong owner cannot reveal the item it points to.
  await models.EmbeddingModel.collection.updateOne({ contentId: foreign._id }, { $set: { contentId: new mongoose.Types.ObjectId() } });
  await models.EmbeddingModel.create({ userId: user._id, contentId: foreign._id, ...space, inputHash: "x", vector: encodeVector(new Float32Array(near)) });
  const find = vi.spyOn(models.EmbeddingModel, "find"); const search = vi.spyOn(vectorIndex, "search");
  expect((await searcher(token)("isolated")).titles).toEqual(["Mine"]);
  expect(find.mock.calls.map(call => String((call[0] as { userId: unknown }).userId))).toEqual([String(user._id)]);
  expect(search.mock.calls.map(call => String(call[0]))).toEqual([String(user._id)]);
  expect((await searcher(other.token)("isolated")).titles).toEqual([]);
  find.mockRestore(); search.mockRestore();
});
it("applies type, intent and starred filters to both stages", async () => {
  const { user, token } = await createUser(); const search = searcher(token);
  const seeded = [];
  for (const [title, fields] of [["note", { type: "note", intent: "try" }], ["article", { type: "article", intent: "try" }], ["quote", { type: "quote", intent: "learn" }]] as const) {
    seeded.push(await add(user._id, { title: `${title} meaning`, ...fields }, near)); await add(user._id, { title: `${title} filterword`, ...fields });
  }
  await models.StarModel.create({ userId: user._id, contentId: seeded[1]!._id });
  expect((await search("filterword")).titles).toHaveLength(6);
  expect((await search("filterword", { type: "note" })).titles.sort()).toEqual(["note filterword", "note meaning"]);
  expect((await search("filterword", { intent: "try" })).titles).toHaveLength(4);
  expect(await search("filterword", { starred: "true" })).toMatchObject({ titles: ["article meaning"], starredIds: [String(seeded[1]!._id)] });
  expect((await search("filterword", { type: "note", starred: "true" })).titles).toEqual([]);
});
it("keeps filtered matches that fall outside the overall top 50", async () => {
  const { user, token } = await createUser();
  const items = await models.ContentModel.insertMany(Array.from({ length: 60 }, (_, i) => ({ userId: user._id, title: `Item ${i}`, type: i === 59 ? "quote" : "note" })));
  await models.EmbeddingModel.insertMany(items.map((item, i) => ({ userId: user._id, contentId: item._id, ...space, inputHash: "x", vector: encodeVector(new Float32Array(i === 59 ? close : near)) })));
  expect((await searcher(token)("crowded")).titles).toHaveLength(50);
  expect((await searcher(token)("crowded", { type: "quote" })).titles).toEqual(["Item 59"]);
});
it.each(["missing_key", "circuit_open", "rate_limited", "timeout"] as const)("falls back to words when the provider reports %s", async reason => {
  const { user, token } = await createUser();
  await add(user._id, { title: "Fallback note" }, near); embed.mockRejectedValue(new EmbeddingError(reason));
  const result = await searcher(token)("fallback");
  expect(result).toMatchObject({ mode: "lexical", titles: ["Fallback note"], reasons: [["title"]] });
});
it("embeds queries of three or more characters only", async () => {
  const { user, token } = await createUser(); const search = searcher(token);
  await add(user._id, { title: "Go guide" }, near); await add(user._id, { title: "Meaning only" }, near);
  // Emoji count as one character each, and surrounding spaces do not count.
  for (const short of ["g", "go", " go ", "🎵🎵"]) expect((await search(short)).mode).toBe("lexical");
  expect(await search("go")).toMatchObject({ titles: ["Go guide"], reasons: [["title"]] });
  expect(embed).not.toHaveBeenCalled();
  expect(await search("gui")).toMatchObject({ mode: "hybrid" });
  expect(embed).toHaveBeenCalledExactlyOnceWith(["gui"], { taskType: "query" });
});
it("falls back to words when vectors cannot be read, and skips the provider when there are none", async () => {
  const { user, token } = await createUser();
  await add(user._id, { title: "Unindexed note" });
  expect(await searcher(token)("unindexed")).toMatchObject({ mode: "lexical", titles: ["Unindexed note"] });
  expect(embed).not.toHaveBeenCalled();
  vi.spyOn(vectorIndex, "hasVectors").mockRejectedValueOnce(new Error("Synthetic DB failure"));
  expect(await searcher(token)("unindexed")).toMatchObject({ mode: "lexical", titles: ["Unindexed note"] });
});
it("matches partial words, and treats $text operators as ordinary text", async () => {
  const { user, token } = await createUser(); const search = searcher(token);
  await add(user._id, { title: "Photography basics" }); await add(user._id, { title: "Cooking", why: "learn knife skills" });
  expect((await search("photogr")).titles).toEqual(["Photography basics"]);
  expect((await search("-photography")).titles).toEqual(["Photography basics"]);
  expect((await search('"basics photography"')).titles).toEqual(["Photography basics"]);
  expect((await search("knife")).reasons).toEqual([["why"]]);
});
it("searches by substring and warns once when the text index is missing", async () => {
  const { user, token } = await createUser(); const search = searcher(token);
  await add(user._id, { title: "Early note" });
  const warn = vi.spyOn(getLogger(), "warn");
  await models.ContentModel.collection.dropIndex("content_text");
  try {
    expect(await search("early")).toMatchObject({ mode: "lexical", titles: ["Early note"], reasons: [["title"]] });
    expect((await search("arly no")).titles).toEqual(["Early note"]);
    expect(warn.mock.calls.flat().filter(message => String(message).includes("text index on contents is missing"))).toHaveLength(1);
  } finally { warn.mockRestore(); await models.ContentModel.createIndexes(); }
});
it("does not hide other text search failures", async () => {
  const { token } = await createUser();
  const find = vi.spyOn(models.ContentModel, "find").mockImplementationOnce(() => { throw Object.assign(new Error("Synthetic failure"), { code: 50 }); });
  try { await api.get("/api/v1/content/search").query({ q: "early" }).set("Authorization", token).expect(500); }
  finally { find.mockRestore(); }
});
it("breaks close ties with stars and recency", async () => {
  const { user, token } = await createUser();
  await add(user._id, { title: "Tie one" }); const starred = await add(user._id, { title: "Tie two" });
  await models.StarModel.create({ userId: user._id, contentId: starred._id });
  expect((await searcher(token)("tie")).titles[0]).toBe("Tie two");
  await add(user._id, { title: "Tie three", createdAt: new Date() }); await models.StarModel.deleteMany({});
  expect((await searcher(token)("tie")).titles[0]).toBe("Tie three");
});
it("sees new, changed and deleted vectors at once despite the cache", async () => {
  const { user, token } = await createUser(); const search = searcher(token);
  const first = await add(user._id, { title: "First" }); await embedContent({ contentId: String(first._id) }, { spacingMs: 0 });
  expect((await search("cached")).titles).toEqual(["First"]);
  const second = await add(user._id, { title: "Second" }); await embedContent({ contentId: String(second._id) }, { spacingMs: 0 });
  expect((await search("cached")).titles.sort()).toEqual(["First", "Second"]);
  await api.delete(`/api/v1/content/${first._id}`).set("Authorization", token).expect(200);
  expect((await search("cached")).titles).toEqual(["Second"]);
});
it("caches vectors per user until a write, and does not cache a read that raced one", async () => {
  const { user } = await createUser(); await add(user._id, { title: "A" }, near);
  const index = new BruteForceVectorIndex(space); const find = vi.spyOn(models.EmbeddingModel, "find");
  const search = () => index.search(user._id, new Float32Array(near), { limit: 50, minScore: 0.5 });
  await search(); await search(); expect(find).toHaveBeenCalledTimes(1);
  index.invalidate(user._id); const racing = search(); index.invalidate(user._id); await racing;
  await search(); expect(find).toHaveBeenCalledTimes(3);
  find.mockRestore();
});
it("caches query embeddings for ten minutes, but not failures", async () => {
  let now = 0;
  const provider = vi.fn(async (_query: string) => new Float32Array(near)).mockRejectedValueOnce(new EmbeddingError("timeout"));
  const embedQuery = cachedQueryEmbedder(provider, { now: () => now });
  await expect(embedQuery("Calm  sea")).rejects.toThrow();
  await embedQuery("Calm  sea"); await embedQuery("calm sea"); expect(provider).toHaveBeenCalledTimes(2);
  now = 10 * 60000; await embedQuery("calm sea"); expect(provider).toHaveBeenCalledTimes(3);
});
