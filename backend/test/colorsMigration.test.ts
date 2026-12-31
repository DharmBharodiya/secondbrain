import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { createUser, models } from "./helpers.js";
import { colorsMigration as migration } from "../src/migrations/018-colors.js";
import { migrations } from "../src/migrations/index.js";
import { runMigrations } from "../src/migrations/runner.js";

const db = () => mongoose.connection.db!, name = "content_owner_colors_created";
const index = async () => (await models.ContentModel.collection.indexes()).find(entry => entry.name === name);
const jobs = () => models.JobModel.find({ type: "extract-colors" }).sort({ runAt: 1 }).lean();
beforeEach(async () => { await migration.down(db()); await db().collection("migrations").deleteMany({}); });
// Raw inserts: existing items have none of the palette fields.
async function seed() {
  const { user } = await createUser(), userId = user._id, meta = { thumbnailUrl: "https://example.com/a.jpg" };
  const { insertedIds } = await models.ContentModel.collection.insertMany([
    { userId, title: "thumbnail", imageUrl: "", meta }, { userId, title: "upload", imageUrl: "https://res.cloudinary.com/a.jpg" }, { userId, title: "both", imageUrl: "https://res.cloudinary.com/b.jpg", meta },
    { userId, title: "waiting", meta }, { userId, title: "finished", meta, paletteStatus: "done" }, { userId, title: "note", imageUrl: "", meta: {} }, { userId, title: "empty", meta: { thumbnailUrl: "" } }, { title: "ownerless", meta },
  ]);
  const ids = Object.values(insertedIds).map(String);
  await models.JobModel.create({ type: "extract-colors", payload: { contentId: ids[3] }, status: "running", dedupeKey: `colors:${ids[3]}` });
  return ids;
}
it("is registered before later migrations, and a dry run reports counts without writing", async () => {
  expect(migrations.slice(-2).map(({ id }) => id)).toEqual([migration.id, "019-image-links"]); await seed(); const lines: string[] = [];
  await runMigrations(db(), [migration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['018-colors up: {"indexesToCreate":1,"jobsToEnqueue":3,"thumbnails":1,"uploads":2}']);
  expect(await jobs()).toHaveLength(1); expect(await index()).toBeUndefined();
});
it("creates the index and queues jobs three seconds apart, once, and rolls back only the index", async () => {
  const ids = await seed(); await migration.up(db());
  expect(await index()).toMatchObject({ key: { userId: 1, colorBuckets: 1, createdAt: -1 } });
  const queued = (await jobs()).filter(job => job.status === "queued");
  expect(queued.map(job => [job.dedupeKey, job.payload])).toEqual(ids.slice(0, 3).map(id => [`colors:${id}`, { contentId: id }]));
  expect(queued.map(job => job.runAt.getTime() - queued[0]!.runAt.getTime())).toEqual([0, 3000, 6000]);
  await migration.up(db()); expect(await jobs()).toHaveLength(4); expect(await migration.plan(db(), "up")).toMatchObject({ indexesToCreate: 0, jobsToEnqueue: 0 });
  expect(await migration.plan(db(), "down")).toEqual({ indexesToDrop: 1 }); await migration.down(db()); expect(await index()).toBeUndefined(); expect(await jobs()).toHaveLength(4);
});
it("uses the same index as the model", async () => { await models.ContentModel.createIndexes(); expect(await index()).toMatchObject({ key: { userId: 1, colorBuckets: 1, createdAt: -1 } }); });
