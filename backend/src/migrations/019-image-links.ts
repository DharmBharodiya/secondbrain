import type { Types } from "mongoose";
import { isGoogleImageLink, looksLikeImageUrl } from "../shared/imageLinks.js";
import type { Db, Migration } from "./runner.js";

const spacingMs = 3000;
// The types a link gets when it is not from a known site, and images saved by address before there was a copy.
const convertible = [null, "article", "default", "image"];

// Every owned link without an image of its own whose address looks like an image, and no waiting job. Only the address is looked at here.
async function* candidates(db: Db) {
  const items = db.collection("contents").aggregate<{ _id: Types.ObjectId; link: string; type?: string | null }>([
    { $match: { userId: { $type: "objectId" }, link: { $type: "string", $ne: "" }, imageUrl: { $in: [null, ""] } } },
    { $sort: { _id: 1 } },
    { $project: { link: 1, type: 1, key: { $concat: ["image:", { $toString: "$_id" }] } } },
    { $lookup: { from: "jobs", localField: "key", foreignField: "dedupeKey", pipeline: [
      { $match: { status: { $in: ["queued", "running"] } } }, { $limit: 1 }, { $project: { _id: 1 } },
    ], as: "activeJobs" } },
    { $match: { "activeJobs.0": { $exists: false } } }, { $project: { link: 1, type: 1 } },
  ]);
  for await (const { _id, link, type } of items) if (looksLikeImageUrl(link)) {
    yield { contentId: _id.toString(), google: isGoogleImageLink(link), convertible: convertible.includes(type ?? null) };
  }
}

// Safe while the previous version is serving traffic: its worker leaves these jobs queued.
export const imageLinksMigration: Migration = {
  id: "019-image-links",
  async plan(db, direction): Promise<Record<string, number>> {
    if (direction === "down") return { jobsToRemove: 0 };
    let imageExtensions = 0, googleLinks = 0, otherTypesSkipped = 0;
    for await (const item of candidates(db)) if (!item.convertible) otherTypesSkipped++; else if (item.google) googleLinks++; else imageExtensions++;
    return { jobsToEnqueue: imageExtensions + googleLinks, imageExtensions, googleLinks, otherTypesSkipped };
  },
  async up(db) {
    // Nothing is converted here. Each job checks what the address really answers first. See modules/images/job.ts.
    // The migration CLI never loads application models, so this mirrors enqueue() and JobSchema defaults.
    const jobs = db.collection("jobs");
    const start = Date.now();
    let enqueued = 0;
    for await (const { contentId, convertible } of candidates(db)) {
      if (!convertible) continue;
      const dedupeKey = `image:${contentId}`, now = new Date();
      await jobs.updateMany({ dedupeKey, status: { $in: ["done", "failed"] } }, { $unset: { dedupeKey: 1 } });
      const result = await jobs.updateOne({ dedupeKey }, { $setOnInsert: {
        type: "convert-image-link", payload: { contentId }, status: "queued", runAt: new Date(start + enqueued * spacingMs),
        attempts: 0, maxAttempts: 5, lockedUntil: null, lastError: null, createdAt: now, updatedAt: now,
      } }, { upsert: true });
      if (result.upsertedCount) enqueued++;
    }
  },
  async down() {
    // Converted items stay images, which are better than the links they came from, and queued jobs are left to finish.
  },
};
