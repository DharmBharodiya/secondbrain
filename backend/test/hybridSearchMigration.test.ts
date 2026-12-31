import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { createUser, models } from "./helpers.js";
import { hybridSearchMigration as migration } from "../src/migrations/010-hybrid-search.js";
import { embeddingJobsMigration } from "../src/migrations/011-embedding-jobs.js";
import { migrations } from "../src/migrations/index.js";
import { runMigrations } from "../src/migrations/runner.js";
const db = () => mongoose.connection.db!;
const contents = () => models.ContentModel.collection;
const old = new Date("2024-01-01T00:00:00Z");
const all = () => contents().find().sort({ _id: 1 }).toArray();
const textIndexes = async () => (await contents().indexes()).filter(index => index.key._fts === "text");
const jobs = () => models.JobModel.find({ type: "embed-content" }).sort({ runAt: 1 }).lean();
beforeEach(async () => {
  await db().collection("migrations").deleteMany({});
  for (const index of await textIndexes()) await contents().dropIndex(index.name!);
  await models.EmbeddingModel.collection.dropIndexes();
});
async function seed() {
  const { user } = await createUser();
  const [bread, baking] = await models.TagModel.create([{ title: "bread" }, { title: "baking" }]);
  const { insertedIds } = await contents().insertMany([
    { userId: user._id, title: "tagged", tags: [bread!._id, baking!._id], createdAt: old, updatedAt: old },
    { userId: user._id, title: "untagged", tags: [], createdAt: old, updatedAt: old },
    { userId: user._id, title: "enriching", createdAt: old, updatedAt: old },
    { userId: user._id, title: "queued", createdAt: old, updatedAt: old },
    { title: "ownerless", createdAt: old, updatedAt: old },
  ]);
  const ids = Object.values(insertedIds).map(String);
  await models.JobModel.create([{ type: "enrich-content", payload: {}, dedupeKey: `enrich:${ids[2]}` }, { type: "other", payload: {}, dedupeKey: `embed:${ids[3]}` }]);
  return { ids, user };
}
it("are registered in order, before later migrations", () => { expect(migrations.slice(9).map(item => item.id)).toEqual([migration.id, embeddingJobsMigration.id, "012-account-deletions", "013-conversations", "014-echo-dismissals", "015-revisit", "016-trails", "017-personal-tokens", "018-colors", "019-image-links"]); });
it("dry run reports counts and writes nothing", async () => {
  await seed(); const before = await all(); const lines: string[] = [];
  await runMigrations(db(), [migration, embeddingJobsMigration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['010-hybrid-search up: {"tagNamesToSet":1,"indexesToCreate":3,"textIndexesToReplace":0}',
    '011-embedding-jobs up: {"tagNamesToSet":1,"jobsToEnqueue":2}']);
  expect(await all()).toEqual(before); expect(await textIndexes()).toEqual([]); expect(await jobs()).toEqual([]);
});
it("010 copies tag titles without enqueueing jobs, and is safe to repeat", async () => {
  await seed(); const before = await all();
  await migration.up(db());
  const after = await all();
  expect(after[0]!.tagNames.toSorted()).toEqual(["baking", "bread"]);
  expect(after.map(({ tagNames: _names, ...item }) => item)).toEqual(before);
  await migration.up(db());
  expect(await all()).toEqual(after); expect(await jobs()).toEqual([]);
  expect(await migration.plan(db(), "up")).toEqual({ tagNamesToSet: 0, indexesToCreate: 0, textIndexesToReplace: 0 });
});
it("011 staggers jobs, skips items with an active job and is safe to repeat", async () => {
  const { ids } = await seed(); await migration.up(db());
  await embeddingJobsMigration.up(db());
  const queued = await jobs();
  expect(queued.map(job => job.payload)).toEqual(ids.slice(0, 2).map(contentId => ({ contentId })));
  expect(queued[1]!.runAt.getTime() - queued[0]!.runAt.getTime()).toBe(3000);
  await embeddingJobsMigration.up(db());
  expect(await jobs()).toEqual(queued);
  expect(await embeddingJobsMigration.plan(db(), "up")).toEqual({ tagNamesToSet: 0, jobsToEnqueue: 0 });
  await embeddingJobsMigration.down(db()); expect(await jobs()).toEqual(queued);
});
it("011 repairs tag names of items the previous version saved after 010 ran", async () => {
  await seed(); await migration.up(db());
  const [tagged, untagged] = await all();
  const [bread, baking] = await models.TagModel.find().sort({ _id: 1 }).lean();
  // The previous version writes tags only: one new item, one item with a tag removed and one with all removed.
  await contents().insertOne({ userId: tagged!.userId, title: "new", tags: [baking!._id], createdAt: old, updatedAt: old });
  await contents().updateOne({ _id: tagged!._id }, { $set: { tags: [bread!._id] } });
  await contents().updateOne({ _id: untagged!._id }, { $set: { tagNames: ["bread"] } });
  expect(await embeddingJobsMigration.plan(db(), "up")).toMatchObject({ tagNamesToSet: 3 });
  await embeddingJobsMigration.up(db());
  const names = Object.fromEntries((await all()).map(item => [item.title, item.tagNames]));
  expect(names).toMatchObject({ tagged: ["bread"], untagged: [], new: ["baking"] });
});
it("011 skips users who turned AI features off", async () => {
  const { user } = await seed(); await models.UserModel.updateOne({ _id: user._id }, { aiFeaturesEnabled: false });
  expect(await embeddingJobsMigration.plan(db(), "up")).toMatchObject({ jobsToEnqueue: 0 });
  await embeddingJobsMigration.up(db()); expect(await jobs()).toEqual([]);
});
it("applies 010 alone with a target, leaving 011 pending", async () => {
  await seed(); const lines: string[] = [];
  const options = { action: "up" as const, confirmDb: db().databaseName, logDatabase: false, log: (line: string) => lines.push(line) };
  const both = [migration, embeddingJobsMigration];
  await expect(runMigrations(db(), both, { ...options, to: "010" })).rejects.toThrow("Unknown migration 010");
  await expect(runMigrations(db(), both, { ...options, action: "down", to: migration.id })).rejects.toThrow("--to only applies to up");
  await expect(runMigrations(db(), both, { action: "up", to: migration.id })).rejects.toThrow("--confirm-db");
  await runMigrations(db(), both, { ...options, to: migration.id });
  expect(await textIndexes()).toHaveLength(1); expect(await jobs()).toEqual([]);
  await runMigrations(db(), both, { action: "status", logDatabase: false, log: line => lines.push(line) });
  expect(lines.slice(-2)).toEqual(["010-hybrid-search: applied", "011-embedding-jobs: pending"]);
  await runMigrations(db(), both, { ...options, to: embeddingJobsMigration.id });
  expect(await jobs()).toHaveLength(2);
});
it("replaces another text index and ranks by weight inside one owner's items", async () => {
  const { user } = await seed(); const other = await createUser("other");
  await contents().createIndex({ notes: "text" }, { name: "legacy_text" });
  expect(await migration.plan(db(), "up")).toMatchObject({ textIndexesToReplace: 1, indexesToCreate: 3 });
  await migration.up(db());
  expect((await textIndexes()).map(index => index.name)).toEqual(["content_text"]);
  await contents().insertMany([{ userId: user._id, title: "x", meta: { siteName: "kayak" } }, { userId: user._id, title: "kayak" }, { userId: other.user._id, title: "kayak" }]);
  const query = models.ContentModel.find({ userId: user._id, $text: { $search: "kayak" } }).sort({ score: { $meta: "textScore" } });
  expect((await query.lean()).map(item => item.title)).toEqual(["kayak", "x"]);
  // The schema declares the same index, so development startup and the migration agree.
  await models.ContentModel.createIndexes(); await models.EmbeddingModel.createIndexes();
});
it("rolls back only the indexes", async () => {
  await seed(); await migration.up(db()); const migrated = await all();
  expect(await migration.plan(db(), "down")).toEqual({ indexesToDrop: 3 });
  await migration.down(db()); await migration.down(db());
  expect(await textIndexes()).toEqual([]); expect(await all()).toEqual(migrated);
});
