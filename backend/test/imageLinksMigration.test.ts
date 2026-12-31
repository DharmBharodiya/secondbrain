import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { createUser, models } from "./helpers.js";
import { imageLinksMigration as migration } from "../src/migrations/019-image-links.js";
import { migrations } from "../src/migrations/index.js";
import { runMigrations } from "../src/migrations/runner.js";

const db = () => mongoose.connection.db!;
const jobs = () => models.JobModel.find({ type: "convert-image-link" }).sort({ runAt: 1 }).lean();
beforeEach(async () => { await db().collection("migrations").deleteMany({}); });
async function seed() {
  const { user } = await createUser(), userId = user._id, link = "https://example.com/photo.jpg";
  const google = `https://www.google.com/imgres?imgurl=${encodeURIComponent("https://example.com/image?id=1")}`;
  const { insertedIds } = await models.ContentModel.collection.insertMany([
    { userId, link, type: "article" }, { userId, link: google, type: "default", imageUrl: "" }, { userId, link: "https://example.com/a.PNG?w=1" }, { userId, link, type: "quote" }, { userId, link, type: "article" },
    { userId, link: "https://example.com/story", type: "article" }, { userId, link: "https://example.com/logo.svg", type: "article" }, { userId, link, type: "image", imageUrl: "https://res.cloudinary.com/a.jpg" }, { userId, link: null, type: "note" }, { link },
  ]);
  const ids = Object.values(insertedIds).map(String);
  await models.JobModel.create({ type: "convert-image-link", payload: { contentId: ids[4] }, status: "running", dedupeKey: `image:${ids[4]}` });
  return ids;
}
it("is the last migration, and a dry run reports counts without writing", async () => {
  expect(migrations.at(-1)).toBe(migration); await seed(); const lines: string[] = [];
  await runMigrations(db(), [migration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['019-image-links up: {"jobsToEnqueue":3,"imageExtensions":2,"googleLinks":1,"otherTypesSkipped":1}']); expect(await jobs()).toHaveLength(1);
});
it("queues jobs three seconds apart, once, and changes no items in either direction", async () => {
  const ids = await seed(), items = () => models.ContentModel.collection.find().sort({ _id: 1 }).toArray(), before = await items(); await migration.up(db());
  const queued = (await jobs()).filter(job => job.status === "queued");
  expect(queued.map(job => [job.dedupeKey, job.payload])).toEqual(ids.slice(0, 3).map(id => [`image:${id}`, { contentId: id }]));
  expect(queued.map(job => job.runAt.getTime() - queued[0]!.runAt.getTime())).toEqual([0, 3000, 6000]);
  await migration.up(db()); expect(await jobs()).toHaveLength(4); expect(await migration.plan(db(), "up")).toMatchObject({ jobsToEnqueue: 0 });
  await migration.down(db()); expect(await jobs()).toHaveLength(4); expect(await items()).toEqual(before);
});
