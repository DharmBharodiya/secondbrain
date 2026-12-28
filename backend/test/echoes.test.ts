import { afterEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models, spendRateLimit } from "./helpers.js";
import { env } from "../src/config/env.js";
import { echoesLimiter } from "../src/middlewares/rateLimits.js";
import { echoDismissalsMigration as migration } from "../src/migrations/014-echo-dismissals.js";
import { migrations } from "../src/migrations/index.js";
import { echoReason } from "../src/modules/echoes/reason.js";
import { CLOSE_SIMILARITY } from "../src/modules/echoes/service.js";
import { vectorIndex } from "../src/modules/search/vectorIndex.js";
import { encodeVector } from "../src/modules/search/vectors.js";
import type { Echo } from "../src/shared/echoes.js";

afterEach(() => vi.restoreAllMocks());
const threshold = env.ECHO_MIN_SIMILARITY;
// Every test's main item points along the first axis, so this vector has exactly the given similarity to it.
const at = (similarity: number) => [similarity, Math.sqrt(1 - similarity ** 2), 0];
type Id = mongoose.Types.ObjectId;
async function add(userId: Id, title: string, vector?: number[], fields: Record<string, unknown> = {}) {
  const content = await models.ContentModel.create({ userId, title, ...fields });
  if (vector) await models.EmbeddingModel.create({ userId, contentId: content._id, model: "test-embedding", dims: 3, inputHash: "x", vector: encodeVector(new Float32Array(vector)) });
  return content;
}
const echoes = async (token: string, id: unknown) => (await api.get(`/api/v1/content/${id}/echoes`).set("Authorization", token).expect(200)).body as { status: string; echoes: Echo[] };
const titles = async (token: string, id: unknown) => (await echoes(token, id)).echoes.map(echo => echo.item.displayTitle);
const dismiss = (token: string, one: unknown, two: unknown) => api.post(`/api/v1/content/${one}/echoes/${two}/dismiss`).set("Authorization", token);

it("returns the three nearest items, closest first, as card fields without scores or private text", async () => {
  const { user, token } = await createUser();
  const main = await add(user._id, "main", at(1));
  await add(user._id, "third", at(0.95), { notes: "private note" }); await add(user._id, "first", at(0.99)); await add(user._id, "fourth", at(0.94));
  await add(user._id, "second", at(0.97), { link: "https://a.example/x", meta: { siteName: "A", thumbnailUrl: "https://a.example/t.png" } });
  const result = await echoes(token, main._id);
  expect(result.status).toBe("ready");
  expect(result.echoes.map(echo => echo.item.displayTitle)).toEqual(["first", "second", "third"]);
  expect(result.echoes[1]).toEqual({ similarity: "close", reason: "Similar topic", item: {
    id: expect.any(String), displayTitle: "second", type: "default", thumbnail: "https://a.example/t.png", siteName: "A", link: "https://a.example/x",
  } });
  expect(JSON.stringify(result)).not.toContain("private note");
});
it("respects the threshold and labels the similarity", async () => {
  const { user, token } = await createUser();
  const main = await add(user._id, "main", at(1));
  await add(user._id, "above", at(threshold + 0.001)); await add(user._id, "below", at(threshold - 0.001));
  await add(user._id, "near", at(CLOSE_SIMILARITY + 0.01));
  const result = await echoes(token, main._id);
  expect(result.echoes.map(echo => [echo.item.displayTitle, echo.similarity])).toEqual([
    ["near", "close"], ["above", threshold + 0.001 >= CLOSE_SIMILARITY ? "close" : "related"],
  ]);
});
it("excludes the item itself and other saves of the same link, but not other items without a link", async () => {
  const { user, token } = await createUser(); const canonicalUrl = "https://a.example/post";
  const main = await add(user._id, "main", at(1), { canonicalUrl });
  await add(user._id, "same link", at(1), { canonicalUrl }); await add(user._id, "other link", at(0.95), { canonicalUrl: "https://a.example/other" });
  const note = await add(user._id, "note", at(0.98)); await add(user._id, "another note", at(0.97));
  expect(await titles(token, main._id)).toEqual(["note", "another note", "other link"]);
  expect(await titles(token, note._id)).toContain("another note");
});
it("never reads or returns another user's items", async () => {
  const { user, token } = await createUser(); const other = await createUser("other");
  const main = await add(user._id, "main", at(1)); await add(user._id, "mine", at(0.95));
  const foreign = await add(other.user._id, "theirs", at(1));
  // Not even through a vector filed under the wrong owner.
  await models.EmbeddingModel.collection.updateOne({ contentId: foreign._id }, { $set: { userId: user._id } });
  expect(await titles(token, main._id)).toEqual(["mine"]);
  const search = vi.spyOn(vectorIndex, "search");
  await api.get(`/api/v1/content/${main._id}/echoes`).set("Authorization", other.token).expect(404);
  expect(search).not.toHaveBeenCalled();
  await api.get(`/api/v1/content/${main._id}/echoes`).expect(401);
  await api.get(`/api/v1/content/${new mongoose.Types.ObjectId()}/echoes`).set("Authorization", token).expect(404);
  await api.get("/api/v1/content/invalid/echoes").set("Authorization", token).expect(400);
});
it("is pending until the item is embedded by the current model, and unavailable when AI features are off", async () => {
  const { user, token } = await createUser();
  const main = await add(user._id, "main"); await add(user._id, "other", at(1));
  expect(await echoes(token, main._id)).toEqual({ status: "pending", echoes: [] });
  const vector = encodeVector(new Float32Array(at(1)));
  await models.EmbeddingModel.create({ userId: user._id, contentId: main._id, model: "old-model", dims: 3, inputHash: "x", vector });
  expect((await echoes(token, main._id)).status).toBe("pending");
  await models.EmbeddingModel.updateOne({ contentId: main._id }, { model: "test-embedding" });
  expect(await titles(token, main._id)).toEqual(["other"]);
  await models.UserModel.updateOne({ _id: user._id }, { aiFeaturesEnabled: false });
  expect(await echoes(token, main._id)).toEqual({ status: "unavailable", echoes: [] });
});
it("is ready and empty when nothing is similar enough", async () => {
  const { user, token } = await createUser();
  const main = await add(user._id, "main", at(1)); await add(user._id, "far", at(0));
  expect(await echoes(token, main._id)).toEqual({ status: "ready", echoes: [] });
});
it("gives the most specific reason the two items share", async () => {
  const tags = (...names: string[]) => names.map(title => ({ title }));
  const main = { tags: tags("Bread", "baking", "try"), link: "https://www.a.example/1", intent: "try" };
  expect(echoReason(main, { ...main, tags: tags("x", "bread", "baking", "try") })).toBe("Both tagged bread, baking");
  expect(echoReason(main, { ...main, tags: [], link: "https://a.example/2" })).toBe("Both from a.example");
  expect(echoReason(main, { ...main, tags: [], link: "https://b.example/2" })).toBe('Both saved as "To try"');
  expect(echoReason(main, { tags: [], link: null, intent: "learn" })).toBe("Similar topic");
  expect(echoReason({ tags: [], intent: null }, { tags: [], intent: null, link: "" })).toBe("Similar topic");
  const { user, token } = await createUser(); const bread = await models.TagModel.create({ title: "bread" });
  const item = await add(user._id, "main", at(1), { tags: [bread._id] }); await add(user._id, "loaf", at(0.95), { tags: [bread._id] });
  expect((await echoes(token, item._id)).echoes[0]!.reason).toBe("Both tagged bread");
});
it("hides a dismissed pair in both directions, storing it once, and fills its place", async () => {
  const { user, token } = await createUser();
  const main = await add(user._id, "main", at(1)); const first = await add(user._id, "first", at(0.99));
  for (const [i, title] of ["b", "c", "d"].entries()) await add(user._id, title, at(0.98 - i / 100));
  expect(await titles(token, first._id)).toContain("main");
  await dismiss(token, main._id, first._id).expect(200);
  expect(await titles(token, main._id)).toEqual(["b", "c", "d"]);
  expect(await titles(token, first._id)).not.toContain("main");
  await dismiss(token, first._id, main._id).expect(200);
  const rows = await models.EchoDismissalModel.find().lean();
  expect(rows).toEqual([expect.objectContaining({ userId: user._id, a: main._id, b: first._id, createdAt: expect.any(Date) })]);
});
it("dismisses only pairs of the caller's own, different items", async () => {
  const { user, token } = await createUser(); const other = await createUser("other");
  const mine = await add(user._id, "mine"), theirs = await add(other.user._id, "theirs");
  await dismiss(token, mine._id, theirs._id).expect(404); await dismiss(other.token, mine._id, theirs._id).expect(404);
  await dismiss(token, mine._id, mine._id).expect(400); await dismiss(token, mine._id, "invalid").expect(400);
  await api.post(`/api/v1/content/${mine._id}/echoes/${theirs._id}/dismiss`).expect(401);
  expect(await models.EchoDismissalModel.countDocuments()).toBe(0);
});
it("exports the caller's dismissals, and removes an item's dismissals with the item", async () => {
  const { user, token } = await createUser(); const other = await createUser("other");
  const [a, b, c] = [await add(user._id, "a"), await add(user._id, "b"), await add(user._id, "c")];
  const [x, y] = [await add(other.user._id, "x"), await add(other.user._id, "y")];
  await dismiss(token, b._id, a._id).expect(200); await dismiss(token, b._id, c._id).expect(200); await dismiss(token, a._id, c._id).expect(200);
  await dismiss(other.token, x._id, y._id).expect(200);
  const exported = async () => (await api.get("/api/v1/export").set("Authorization", token).expect(200)).body.echoDismissals as { itemIds: string[]; createdAt: string }[];
  expect((await exported()).map(row => row.itemIds)).toEqual([[a, c], [b, c], [a, b]].map(pair => pair.map(item => String(item._id))));
  expect(Object.keys((await exported())[0]!)).toEqual(["itemIds", "createdAt"]);
  await api.delete(`/api/v1/content/${b._id}`).set("Authorization", token).expect(200);
  expect((await exported()).map(row => row.itemIds)).toEqual([[String(a._id), String(c._id)]]);
  expect(await models.EchoDismissalModel.countDocuments({ userId: other.user._id })).toBe(1);
});
it("limits requests to 60 per user per minute", async () => {
  const { user, token } = await createUser(); const other = await createUser("other");
  const mine = await add(user._id, "mine"), theirs = await add(other.user._id, "theirs");
  await spendRateLimit(echoesLimiter, String(user._id), 60);
  expect((await api.get(`/api/v1/content/${mine._id}/echoes`).set("Authorization", token).expect(429)).body.error.code).toBe("rate_limited");
  await api.get(`/api/v1/content/${theirs._id}/echoes`).set("Authorization", other.token).expect(200);
});
it("returns the new item's ID after a save, and still finds the word \"echoes\" by the older search URL", async () => {
  const { token } = await createUser();
  const { body } = await api.post("/api/v1/content").set("Authorization", token).send({ title: "Mountain echoes", type: "note" }).expect(201);
  expect(body).toEqual({ message: "Content added.", contentId: String((await models.ContentModel.findOne().lean())!._id) });
  expect((await api.get("/api/v1/content/search/echoes").set("Authorization", token).expect(200)).body.searchResults).toHaveLength(1);
});
it("migration 014 creates the same index as the model, and only that", async () => {
  const db = mongoose.connection.db!, collection = models.EchoDismissalModel.collection;
  const named = async () => (await collection.indexes()).filter(index => index.name !== "_id_").map(({ name, key, unique }) => ({ name, key, unique }));
  const expected = [{ name: "echo_dismissals_pair", key: { userId: 1, a: 1, b: 1 }, unique: true }];
  expect(await named()).toEqual(expected);
  expect(await migration.plan(db, "down")).toEqual({ indexesToDrop: 1 });
  await migration.down(db); await migration.down(db); expect(await named()).toEqual([]);
  expect(await migration.plan(db, "up")).toEqual({ indexesToCreate: 1 });
  await migration.up(db); await migration.up(db); expect(await named()).toEqual(expected);
  expect(await migration.plan(db, "up")).toEqual({ indexesToCreate: 0 });
  expect(migrations.at(-1)).toBe(migration);
});
