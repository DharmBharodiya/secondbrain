import type { Types } from "mongoose";
import { colorIndex } from "../modules/colors/colorIndex.js";
import { hasIndex, type Db, type Migration } from "./runner.js";

const spacingMs = 3000;
const address = { $type: "string", $ne: "" } as const;

// Every owned item with an image whose colors are not known yet, and no waiting job.
function candidates(db: Db) {
  return db.collection("contents").aggregate<{ _id: Types.ObjectId; uploaded: boolean }>([
    { $match: { userId: { $type: "objectId" }, paletteStatus: { $ne: "done" }, $or: [{ imageUrl: address }, { "meta.thumbnailUrl": address }] } },
    { $sort: { _id: 1 } },
    { $project: { key: { $concat: ["colors:", { $toString: "$_id" }] }, uploaded: { $gt: ["$imageUrl", ""] } } },
    { $lookup: { from: "jobs", localField: "key", foreignField: "dedupeKey", pipeline: [
      { $match: { status: { $in: ["queued", "running"] } } }, { $limit: 1 }, { $project: { _id: 1 } },
    ], as: "activeJobs" } },
    { $match: { "activeJobs.0": { $exists: false } } }, { $project: { uploaded: 1 } },
  ]);
}

// Safe while the previous version is serving traffic: it ignores the index, and its worker leaves these jobs queued.
export const colorsMigration: Migration = {
  id: "018-colors",
  async plan(db, direction): Promise<Record<string, number>> {
    const exists = await hasIndex(db, "contents", colorIndex.name);
    if (direction === "down") return { indexesToDrop: exists ? 1 : 0 };
    let thumbnails = 0, uploads = 0;
    for await (const { uploaded } of candidates(db)) if (uploaded) uploads++; else thumbnails++;
    return { indexesToCreate: exists ? 0 : 1, jobsToEnqueue: thumbnails + uploads, thumbnails, uploads };
  },
  async up(db) {
    await db.collection("contents").createIndex(colorIndex.key, { name: colorIndex.name });
    // The migration CLI never loads application models, so this mirrors enqueue() and JobSchema defaults.
    const jobs = db.collection("jobs");
    const start = Date.now();
    let enqueued = 0;
    for await (const { _id } of candidates(db)) {
      const contentId = _id.toString(), dedupeKey = `colors:${contentId}`, now = new Date();
      await jobs.updateMany({ dedupeKey, status: { $in: ["done", "failed"] } }, { $unset: { dedupeKey: 1 } });
      const result = await jobs.updateOne({ dedupeKey }, { $setOnInsert: {
        type: "extract-colors", payload: { contentId }, status: "queued", runAt: new Date(start + enqueued * spacingMs),
        attempts: 0, maxAttempts: 5, lockedUntil: null, lastError: null, createdAt: now, updatedAt: now,
      } }, { upsert: true });
      if (result.upsertedCount) enqueued++;
    }
  },
  async down(db) {
    // Palettes are derived data that older versions ignore, and queued jobs are left to finish.
    if (await hasIndex(db, "contents", colorIndex.name)) await db.collection("contents").dropIndex(colorIndex.name);
  },
};
