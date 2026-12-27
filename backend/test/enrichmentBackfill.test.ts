import { beforeEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { models } from "./helpers.js";
import { Worker } from "../src/jobs/queue.js";
import { runMigrations } from "../src/migrations/runner.js";
import { migrations } from "../src/migrations/index.js";
import { enrichmentBackfillMigration } from "../src/migrations/008-enrichment-backfill.js";
const db = () => mongoose.connection.db!;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3600000);
const link = "https://example.com/story";
beforeEach(async () => { await db().collection("migrations").deleteMany({}); });
// Raw inserts: legacy documents have no enrichment object at all.
async function seed(items: Record<string, unknown>[]) {
  const { insertedIds } = await models.ContentModel.collection.insertMany(items.map(item => ({ updatedAt: hoursAgo(1000), ...item })));
  return Object.values(insertedIds).map(String);
}
const jobs = () => models.JobModel.find({ type: "enrich-content" }).sort({ runAt: 1 }).lean();
it("registers migration 008 after 007", () => {
  const ids = migrations.map(migration => migration.id);
  expect(ids.indexOf("008-enrichment-backfill")).toBe(ids.indexOf("007-canonical-urls") + 1);
});
it("selects only linked items without a status or with an old failure", async () => {
  const ids = await seed([
    { title: "legacy", link }, { title: "empty", link, enrichment: {} },
    { title: "old failure", link, enrichment: { status: "failed", fetchedAt: hoursAgo(25) } },
    { title: "old scheduling failure", link, enrichment: { status: "failed", requestedAt: hoursAgo(25) } },
    { title: "undated failure", link, enrichment: { status: "failed" } },
    { title: "recent failure", link, enrichment: { status: "failed", fetchedAt: hoursAgo(23) } },
    { title: "recent scheduling failure", link, enrichment: { status: "failed", requestedAt: hoursAgo(1) } },
    ...["done", "pending", "skipped"].map(status => ({ title: status, link, enrichment: { status, fetchedAt: hoursAgo(100) } })),
    { title: "note" }, { title: "null", link: null }, { title: "blank", link: "" }, { title: "invalid", link: "not a URL" },
  ]);
  const before = await models.ContentModel.collection.find().toArray();
  expect(await enrichmentBackfillMigration.plan(db(), "up")).toEqual({ jobsToEnqueue: 5, invalidLinks: 1 });
  await enrichmentBackfillMigration.up(db());
  expect((await jobs()).map(job => (job.payload as { contentId: string }).contentId)).toEqual(ids.slice(0, 5));
  expect(await models.ContentModel.collection.find().toArray()).toEqual(before);
});
it("dry run reports the count and writes nothing", async () => {
  await seed([{ link }, { link }]); const lines: string[] = [];
  await runMigrations(db(), [enrichmentBackfillMigration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['008-enrichment-backfill up: {"jobsToEnqueue":2,"invalidLinks":0}']);
  expect(await models.JobModel.countDocuments()).toBe(0); expect(await db().collection("migrations").countDocuments()).toBe(0);
});
it("starts one job every three seconds, without gaps for skipped links", async () => {
  await seed([{ link }, { link: "invalid" }, { link }, { link }, { link }]); const start = Date.now();
  await enrichmentBackfillMigration.up(db());
  const times = (await jobs()).map(job => job.runAt.getTime());
  expect(times.map(time => time - times[0]!)).toEqual([0, 3000, 6000, 9000]);
  expect(times[0]).toBeGreaterThanOrEqual(start); expect(times[0]).toBeLessThanOrEqual(Date.now());
});
it("re-running enqueues nothing new while jobs are queued, running or finished", async () => {
  const [queued, running] = await seed([{ link }, { link }, { link }]);
  await models.JobModel.create({ type: "enrich-content", payload: { contentId: running }, status: "running", dedupeKey: `enrich:${running}` });
  await enrichmentBackfillMigration.up(db());
  const first = await jobs(); expect(first).toHaveLength(3);
  expect(await enrichmentBackfillMigration.plan(db(), "up")).toEqual({ jobsToEnqueue: 0, invalidLinks: 0 });
  await enrichmentBackfillMigration.up(db()); expect(await jobs()).toEqual(first);
  await models.JobModel.deleteMany({ "payload.contentId": queued });
  await models.ContentModel.updateOne({ _id: queued }, { $set: { enrichment: { status: "done" } } });
  await enrichmentBackfillMigration.up(db()); expect(await jobs()).toHaveLength(2);
});
it("writes jobs identical in shape to the application's, which the worker can run and retry", async () => {
  const [id] = await seed([{ link }]);
  // A finished job from an older release may still hold the key.
  await models.JobModel.create({ type: "enrich-content", payload: { contentId: id }, status: "failed", dedupeKey: `enrich:${id}` });
  await enrichmentBackfillMigration.up(db());
  const job = await models.JobModel.collection.findOne({ status: "queued" });
  const reference = (await models.JobModel.create({ type: "enrich-content", payload: { contentId: id }, dedupeKey: "reference", runAt: hoursAgo(-1) })).toObject();
  expect(Object.keys(job!).sort()).toEqual(Object.keys(reference).filter(key => key !== "__v").sort());
  for (const key of ["type", "payload", "status", "attempts", "maxAttempts", "lockedUntil", "lastError"] as const) expect(job![key]).toEqual(reference[key]);
  const handler = vi.fn().mockRejectedValueOnce(new Error("temporary"));
  await new Worker({ "enrich-content": handler }).runOnce();
  expect(handler).toHaveBeenCalledWith({ contentId: id });
  expect(await models.JobModel.findById(job!._id)).toMatchObject({ status: "queued", attempts: 1 });
});
it("rollback leaves content and queued jobs in place", async () => {
  await seed([{ link }]); await enrichmentBackfillMigration.up(db());
  expect(await enrichmentBackfillMigration.plan(db(), "down")).toEqual({ jobsToRemove: 0 });
  await enrichmentBackfillMigration.down(db()); expect(await jobs()).toHaveLength(1);
});
