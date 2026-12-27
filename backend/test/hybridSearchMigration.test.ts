import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { createUser, models } from "./helpers.js";
import { hybridSearchMigration as migration } from "../src/migrations/010-hybrid-search.js";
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
it("is registered last", () => { expect(migrations.at(-1)).toBe(migration); });
it("dry run reports counts and writes nothing", async () => {
  await seed(); const before = await all(); const lines: string[] = [];
  await runMigrations(db(), [migration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['010-hybrid-search up: {"tagNamesToSet":1,"indexesToCreate":3,"textIndexesToReplace":0,"jobsToEnqueue":2}']);
  expect(await all()).toEqual(before); expect(await textIndexes()).toEqual([]); expect(await jobs()).toEqual([]);
});
it("copies tag titles, staggers jobs and is safe to repeat", async () => {
  const { ids } = await seed(); const before = await all();
  await migration.up(db());
  const after = await all();
  expect(after[0]!.tagNames.toSorted()).toEqual(["baking", "bread"]);
  expect(after.map(({ tagNames: _names, ...item }) => item)).toEqual(before);
  const queued = await jobs();
  expect(queued.map(job => job.payload)).toEqual(ids.slice(0, 2).map(contentId => ({ contentId })));
  expect(queued[1]!.runAt.getTime() - queued[0]!.runAt.getTime()).toBe(3000);
  await migration.up(db());
  expect(await all()).toEqual(after); expect(await jobs()).toEqual(queued);
  expect(await migration.plan(db(), "up")).toEqual({ tagNamesToSet: 0, indexesToCreate: 0, textIndexesToReplace: 0, jobsToEnqueue: 0 });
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
  expect(await textIndexes()).toEqual([]); expect(await all()).toEqual(migrated); expect(await jobs()).toHaveLength(2);
});
