import type { Types } from "mongoose";
import { canonicalizeUrl } from "../shared/urls.js";
import type { Db, Migration } from "./runner.js";

const spacingMs = 3000;
const retryFailedAfterMs = 24 * 3600000;

async function* candidates(db: Db) {
  const cutoff = new Date(Date.now() - retryFailedAfterMs);
  const items = db.collection("contents").aggregate<{ _id: Types.ObjectId; link: string }>([
    { $match: { link: { $type: "string", $ne: "" }, $or: [
      { "enrichment.status": null },
      // Scheduling failures have no fetchedAt; entirely undated failures count as old.
      { "enrichment.status": "failed", $expr: { $lt: [{ $ifNull: ["$enrichment.fetchedAt", { $ifNull: ["$enrichment.requestedAt", "$updatedAt"] }] }, cutoff] } },
    ] } },
    { $sort: { _id: 1 } },
    { $lookup: { from: "jobs", let: { key: { $concat: ["enrich:", { $toString: "$_id" }] } }, pipeline: [
      { $match: { $expr: { $and: [{ $eq: ["$dedupeKey", "$$key"] }, { $in: ["$status", ["queued", "running"]] }] } } }, { $limit: 1 },
    ], as: "activeJobs" } },
    { $match: { "activeJobs.0": { $exists: false } } }, { $project: { _id: 1, link: 1 } },
  ]);
  for await (const item of items) {
    let valid = true;
    try { canonicalizeUrl(item.link); } catch { valid = false; }
    yield { contentId: item._id.toString(), valid };
  }
}

export const enrichmentBackfillMigration: Migration = {
  id: "008-enrichment-backfill",
  async plan(db, direction): Promise<Record<string, number>> {
    if (direction === "down") return { jobsToRemove: 0 };
    let jobsToEnqueue = 0, invalidLinks = 0;
    for await (const { valid } of candidates(db)) if (valid) jobsToEnqueue++; else invalidLinks++;
    return { jobsToEnqueue, invalidLinks };
  },
  async up(db) {
    // The migration CLI never loads application models, so this mirrors enqueue() and JobSchema defaults.
    const jobs = db.collection("jobs");
    const start = Date.now();
    let enqueued = 0;
    for await (const { contentId, valid } of candidates(db)) {
      if (!valid) continue;
      const dedupeKey = `enrich:${contentId}`, now = new Date();
      await jobs.updateMany({ dedupeKey, status: { $in: ["done", "failed"] } }, { $unset: { dedupeKey: 1 } });
      const result = await jobs.updateOne({ dedupeKey }, { $setOnInsert: {
        type: "enrich-content", payload: { contentId }, status: "queued", runAt: new Date(start + enqueued * spacingMs),
        attempts: 0, maxAttempts: 5, lockedUntil: null, lastError: null, createdAt: now, updatedAt: now,
      } }, { upsert: true });
      if (result.upsertedCount) enqueued++;
    }
  },
  async down() {
    // Queued jobs only refresh metadata and may already be running, so they are left to finish.
  },
};
