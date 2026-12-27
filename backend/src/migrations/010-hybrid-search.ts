import type { mongo, Types } from "mongoose";
import { contentTextIndex } from "../modules/search/textIndex.js";
import { hasIndex, type Db, type Migration } from "./runner.js";

const spacingMs = 3000;
const embeddingIndexes = [
  { name: "embeddings_owner", key: { userId: 1 }, options: {} },
  { name: "embeddings_content", key: { contentId: 1 }, options: { unique: true } },
] as const;
const missingTagNames = { "tags.0": { $exists: true }, tagNames: { $exists: false } };

async function textIndexes(db: Db) {
  if (!await db.listCollections({ name: "contents" }).hasNext()) return [];
  return (await db.collection("contents").indexes()).filter(index => index.key._fts === "text");
}
const isCurrent = (index: mongo.IndexDescriptionInfo) => index.name === contentTextIndex.name;

// Every owned item without a waiting job. Items still being enriched are embedded when that finishes,
// and items whose text is already embedded are skipped by the job itself.
function candidates(db: Db) {
  return db.collection("contents").aggregate<{ _id: Types.ObjectId }>([
    { $match: { userId: { $type: "objectId" } } }, { $sort: { _id: 1 } },
    { $project: { keys: [{ $concat: ["embed:", { $toString: "$_id" }] }, { $concat: ["enrich:", { $toString: "$_id" }] }] } },
    { $lookup: { from: "jobs", localField: "keys", foreignField: "dedupeKey", pipeline: [
      { $match: { status: { $in: ["queued", "running"] } } }, { $limit: 1 }, { $project: { _id: 1 } },
    ], as: "activeJobs" } },
    { $match: { "activeJobs.0": { $exists: false } } }, { $project: { _id: 1 } },
  ]);
}

export const hybridSearchMigration: Migration = {
  id: "010-hybrid-search",
  async plan(db, direction): Promise<Record<string, number>> {
    const text = await textIndexes(db);
    const found = await Promise.all(embeddingIndexes.map(index => hasIndex(db, "embeddings", index.name)));
    if (direction === "down") return { indexesToDrop: text.filter(isCurrent).length + found.filter(Boolean).length };
    let jobsToEnqueue = 0;
    for await (const _item of candidates(db)) jobsToEnqueue++;
    return {
      tagNamesToSet: await db.collection("contents").countDocuments(missingTagNames),
      indexesToCreate: (text.some(isCurrent) ? 0 : 1) + found.filter(exists => !exists).length,
      textIndexesToReplace: text.filter(index => !isCurrent(index)).length,
      jobsToEnqueue,
    };
  },
  async up(db) {
    const contents = db.collection("contents");
    await contents.aggregate([
      { $match: missingTagNames },
      { $lookup: { from: "tags", localField: "tags", foreignField: "_id", as: "found" } },
      { $project: { tagNames: "$found.title" } },
      { $merge: { into: "contents", on: "_id", whenMatched: "merge", whenNotMatched: "discard" } },
    ]).toArray();
    for (const index of await textIndexes(db)) if (!isCurrent(index)) await contents.dropIndex(index.name!);
    await contents.createIndex(contentTextIndex.key, { name: contentTextIndex.name, weights: contentTextIndex.weights });
    for (const { name, key, options } of embeddingIndexes) await db.collection("embeddings").createIndex(key, { name, ...options });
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
  async down(db) {
    // Embeddings and tag names are derived data that older versions ignore. Queued jobs are left alone.
    if (await hasIndex(db, "contents", contentTextIndex.name)) await db.collection("contents").dropIndex(contentTextIndex.name);
    for (const { name } of embeddingIndexes) if (await hasIndex(db, "embeddings", name)) await db.collection("embeddings").dropIndex(name);
  },
};
