import { ContentModel } from "../db.js";
import { enqueue, type Payload } from "./queue.js";
import { purgeOrphanedEmbeddings } from "../modules/search/embeddings.js";
import { purgeOrphanedConversations } from "../modules/ask/conversations.js";
import { resumeAccountDeletions } from "../modules/account/deletion.js";
import { resumeAssetDeletions } from "../utils/assets.js";
import { sweepOrphanTags } from "../utils/tags.js";
import { scheduleEnrichment } from "../enrichment/handler.js";
const interval = 10 * 60000;
export async function ensureEnrichmentSweep(now = new Date()) {
  const runAt = new Date((Math.floor(now.getTime() / interval) + 1) * interval);
  return enqueue("sweep-enrichment", {}, { runAt, dedupeKey: `sweep-enrichment:${runAt.toISOString()}` });
}
export async function sweepEnrichment(_payload: Payload, now = new Date()) {
  // Schedule before acknowledgement, using the next slot's key, not the active key.
  // A scheduling failure throws and the current durable job retries.
  await ensureEnrichmentSweep(now);
  const cutoff = new Date(now.getTime() - 5 * 60000);
  const items = await ContentModel.aggregate<{ _id: import("mongoose").Types.ObjectId }>([
    { $match: { "enrichment.status": "pending", $or: [
      { "enrichment.requestedAt": { $lt: cutoff } },
      { "enrichment.requestedAt": null, updatedAt: { $lt: cutoff } },
    ] } },
    { $sort: { updatedAt: 1, _id: 1 } },
    { $lookup: { from: "jobs", let: { key: { $concat: ["enrich:", { $toString: "$_id" }] } }, pipeline: [
      { $match: { $expr: { $and: [{ $eq: ["$dedupeKey", "$$key"] }, { $in: ["$status", ["queued", "running"]] }] } } }, { $limit: 1 },
    ], as: "activeJobs" } },
    { $match: { "activeJobs.0": { $exists: false } } }, { $limit: 100 }, { $project: { _id: 1 } },
  ]);
  for (const item of items) await scheduleEnrichment(item._id.toString());
  await purgeOrphanedEmbeddings();
  await purgeOrphanedConversations();
  await resumeAccountDeletions();
  await resumeAssetDeletions(now);
  await sweepOrphanTags();
}
