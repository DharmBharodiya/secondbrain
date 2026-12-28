import { expect, it } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models } from "./helpers.js";
import { sweepEnrichment } from "../src/jobs/enrichmentSweep.js";
import { conversationsMigration as migration } from "../src/migrations/013-conversations.js";
import { migrations } from "../src/migrations/index.js";
import { readHistory, saveTurn } from "../src/modules/ask/conversations.js";

const base = "/api/v1/ask/conversations";
async function owner(name = "owner") {
  const { user, token } = await createUser(name);
  return { user, call: (method: "get" | "delete", path = "") => api[method](base + path).set("Authorization", token), exported: () => api.get("/api/v1/export").set("Authorization", token) };
}
const save = (title: string, link = "") => (userId: mongoose.Types.ObjectId) => models.ContentModel.create({ userId, title, type: "article", link, meta: { siteName: "Site", thumbnailUrl: "https://img.example/a.png" } });

it("reads a conversation with its cited items as they are now", async () => {
  const { user, call } = await owner();
  const kept = await save("Loaf", "https://crumb.example/")(user._id), gone = await save("Gone")(user._id);
  const id = await saveTurn(user._id, undefined, "bread?", "A [1] b [2]", [{ n: 1, itemId: kept._id, quote: "75%" }, { n: 2, itemId: gone._id, quote: "secret" }], "partial");
  await models.ContentModel.updateOne({ _id: kept._id }, { title: "Renamed loaf" }); await models.ContentModel.deleteOne({ _id: gone._id });
  const { conversation } = (await call("get", `/${id}`).expect(200)).body;
  expect(conversation).toEqual({
    id, title: "bread?", createdAt: expect.any(String), updatedAt: expect.any(String), messages: [
      { role: "user", content: "bread?", citations: [] },
      { role: "assistant", content: "A [1] b [2]", confidence: "partial", citations: [
        { n: 1, quote: "75%", item: { id: String(kept._id), displayTitle: "Renamed loaf", type: "article", thumbnail: "https://img.example/a.png", siteName: "Site", link: "https://crumb.example/" } },
        { n: 2, item: null },
      ] },
    ],
  });
});
it("lists the 20 most recently used conversations, with short titles", async () => {
  const { user, call } = await owner(); const other = await owner("other");
  await saveTurn(other.user._id, undefined, "foreign", "a", []);
  const ids: string[] = [];
  for (let i = 0; i < 22; i++) ids.push(await saveTurn(user._id, undefined, i ? `q${i}` : "long  question ".repeat(20), "a", []));
  await models.ConversationModel.bulkWrite(ids.map((id, i) => ({ updateOne: { filter: { _id: new mongoose.Types.ObjectId(id) }, update: { $set: { updatedAt: new Date(2026, 0, 1 + i) } }, timestamps: false } })));
  await saveTurn(user._id, ids[0], "again", "a", []);
  const { conversations } = (await call("get").expect(200)).body;
  expect(conversations.map((row: { id: string }) => row.id)).toEqual([ids[0], ...ids.slice(3).reverse()]);
  expect(conversations[0].title).toHaveLength(80); expect(conversations[0].title).toMatch(/^long question long.*…$/);
  expect(conversations[0]).not.toHaveProperty("messages");
});
it("hides conversations from everyone but their owner", async () => {
  const { user, call } = await owner(); const other = await owner("other");
  const id = await saveTurn(user._id, undefined, "private question", "private answer", []);
  for (const method of ["get", "delete"] as const) expect((await other.call(method, `/${id}`).expect(404)).body.error.code).toBe("not_found");
  expect(await readHistory(other.user._id, id, 3)).toBeNull();
  await saveTurn(other.user._id, id, "injected", "injected", []);
  expect((await other.call("get").expect(200)).body.conversations).toEqual([]);
  expect((await call("get", `/${id}`).expect(200)).body.conversation.messages).toHaveLength(2);
  await call("delete", `/${id}`).expect(200); await call("get", `/${id}`).expect(404); await call("delete", `/${id}`).expect(404);
  expect((await call("get", "/not-an-id").expect(400)).body.error.code).toBe("invalid_id");
  for (const request of [api.get(base), api.get(`${base}/${id}`), api.delete(`${base}/${id}`)]) await request.expect(401);
});
it("never shows a citation of another user's item", async () => {
  const { user, call } = await owner(); const other = await owner("other");
  const foreign = await save("Foreign")(other.user._id);
  const id = await saveTurn(user._id, undefined, "q", "a [1]", [{ n: 1, itemId: foreign._id, quote: "foreign words" }]);
  const { body } = await call("get", `/${id}`).expect(200);
  expect(body.conversation.messages[1].citations).toEqual([{ n: 1, item: null }]); expect(JSON.stringify(body)).not.toMatch(/foreign/i);
  expect((await readHistory(user._id, id, 3))![1]!.sources).toEqual([]);
});
it("does not bring back a conversation deleted while its answer was being written, and caps its length", async () => {
  const { user } = await owner();
  const id = await saveTurn(user._id, undefined, "q0", "a", []);
  for (let i = 1; i <= 51; i++) await saveTurn(user._id, id, `q${i}`, "a", []);
  const { messages } = (await models.ConversationModel.findById(id).lean())!;
  expect(messages).toHaveLength(100); expect(messages[0]!.content).toBe("q2"); expect(messages.at(-2)!.content).toBe("q51");
  expect((await readHistory(user._id, id, 3))!.map(message => message.content)).toEqual(["q49", "a", "q50", "a", "q51", "a"]);
  await models.ConversationModel.deleteOne({ _id: id }); await saveTurn(user._id, id, "late", "a", []);
  expect(await models.ConversationModel.countDocuments()).toBe(0);
});
it("exports only the caller's conversations", async () => {
  const { user, exported } = await owner(); const other = await owner("other");
  const item = await save("Loaf")(user._id);
  const id = await saveTurn(user._id, undefined, "bread?", "A [1]", [{ n: 1, itemId: item._id }]);
  await saveTurn(other.user._id, undefined, "foreign question", "a", []);
  const { body } = await exported().expect(200);
  expect(body.conversations).toEqual([{ id, title: "bread?", createdAt: expect.any(String), updatedAt: expect.any(String), messages: [
    { role: "user", content: "bread?", citations: [] }, { role: "assistant", content: "A [1]", citations: [{ n: 1, itemId: String(item._id) }] },
  ] }]);
  expect(JSON.stringify(body)).not.toContain("foreign");
});
it("removes a deleted account's conversations and keeps everyone else's", async () => {
  const { user } = await owner(); const other = await owner("other");
  await saveTurn(user._id, undefined, "q", "a", []); await saveTurn(other.user._id, undefined, "kept", "a", []);
  await models.UserModel.deleteOne({ _id: user._id }); await sweepEnrichment({});
  expect((await models.ConversationModel.find().lean()).map(row => row.title)).toEqual(["kept"]);
});
it("migration 013 creates the same indexes as the model, and only those", async () => {
  const db = mongoose.connection.db!, collection = models.ConversationModel.collection;
  const named = async () => (await collection.indexes()).filter(index => index.name !== "_id_").map(({ name, key, expireAfterSeconds }) => ({ name, key, expireAfterSeconds }));
  const fromModel = await named();
  expect(fromModel).toContainEqual({ name: "conversations_ttl", key: { updatedAt: 1 }, expireAfterSeconds: 2592000 });
  expect(await migration.plan(db, "down")).toEqual({ indexesToDrop: 2 });
  await migration.down(db); expect(await named()).toEqual([]);
  expect(await migration.plan(db, "up")).toEqual({ indexesToCreate: 2 });
  await migration.up(db); expect(await named()).toEqual(fromModel);
  await migration.up(db); expect(await migration.plan(db, "up")).toEqual({ indexesToCreate: 0 });
  expect(migrations.at(-1)).toBe(migration);
});
