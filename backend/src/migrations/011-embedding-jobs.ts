import type { Types } from "mongoose";
import { countOutdatedTagNames, refreshTagNames } from "./tagNames.js";
import type { Db, Migration } from "./runner.js";

const spacingMs = 3000;

// Every owned item without a waiting job, except those of users who turned AI features off. Items still being enriched are embedded when that finishes,
// and items whose text is already embedded are skipped by the job itself.
function candidates(db: Db) {
  return db.collection("contents").aggregate<{ _id: Types.ObjectId }>([
    { $match: { userId: { $type: "objectId" } } }, { $sort: { _id: 1 } },
    { $lookup: { from: "users", localField: "userId", foreignField: "_id", pipeline: [
      { $match: { aiFeaturesEnabled: false } }, { $project: { _id: 1 } },
    ], as: "optedOut" } },
    { $match: { "optedOut.0": { $exists: false } } },
    { $project: { keys: [{ $concat: ["embed:", { $toString: "$_id" }] }, { $concat: ["enrich:", { $toString: "$_id" }] }] } },
    { $lookup: { from: "jobs", localField: "keys", foreignField: "dedupeKey", pipeline: [
      { $match: { status: { $in: ["queued", "running"] } } }, { $limit: 1 }, { $project: { _id: 1 } },
    ], as: "activeJobs" } },
    { $match: { "activeJobs.0": { $exists: false } } }, { $project: { _id: 1 } },
  ]);
}

// Run only after the version that handles embed-content jobs is deployed.
export const embeddingJobsMigration: Migration = {
  id: "011-embedding-jobs",
  async plan(db, direction): Promise<Record<string, number>> {
    if (direction === "down") return {};
    let jobsToEnqueue = 0;
    for await (const _item of candidates(db)) jobsToEnqueue++;
    return { tagNamesToSet: await countOutdatedTagNames(db), jobsToEnqueue };
  },
  async up(db) {
    // The previous version kept saving items without tag names between 010 and the deploy.
    await refreshTagNames(db);
    // The migration CLI never loads application models, so this mirrors enqueue() and JobSchema defaults.
    const jobs = db.collection("jobs");
    const start = Date.now();
    let enqueued = 0;
    for await (const { _id } of candidates(db)) {
      const contentId = _id.toString(), dedupeKey = `embed:${contentId}`, now = new Date();
      await jobs.updateMany({ dedupeKey, status: { $in: ["done", "failed"] } }, { $unset: { dedupeKey: 1 } });
      const result = await jobs.updateOne({ dedupeKey }, { $setOnInsert: {
        type: "embed-content", payload: { contentId }, status: "queued", runAt: new Date(start + enqueued * spacingMs),
        attempts: 0, maxAttempts: 5, lockedUntil: null, lastError: null, createdAt: now, updatedAt: now,
      } }, { upsert: true });
      if (result.upsertedCount) enqueued++;
    }
  },
  async down() {
    // Nothing to undo: queued jobs are left to finish. Rolling back only allows 011 to run again.
  },
};
