import mongoose from "mongoose";
import { embeddings } from "../../config/embeddings.js";
import { ContentModel, EmbeddingModel, JobModel, UserModel } from "../../db.js";
import { EmbeddingError, type EmbeddingFailure } from "../../integrations/llm.js";
import { enqueue, type Payload } from "../../jobs/queue.js";
import { RetryLaterError } from "../../jobs/retryLater.js";
import { getLogger } from "../../logger.js";
import type { PopulatedTag } from "../../utils/contentDTO.js";
import { aiEnabledFor } from "./aiSetting.js";
import { documentText, inputHash } from "./documentText.js";
import { vectorIndex } from "./vectorIndex.js";
import { encodeVector } from "./vectors.js";

// A running job may already have read the old state, so it gets a follow-up job.
async function enqueueLatest(type: string, payload: Payload, key: string) {
  for (const dedupeKey of [key, `${key}:next`]) {
    const now = new Date();
    if (await enqueue(type, payload, { dedupeKey })) return;
    const waiting = await JobModel.findOneAndUpdate({ dedupeKey, status: "queued" }, { $min: { runAt: now } }).lean();
    if (waiting) return;
  }
}
// Best effort: search still works on words, so a scheduling problem never fails the caller.
export async function scheduleEmbedding(contentId: string) {
  try {
    const content = await ContentModel.findById(contentId).select("userId").lean();
    if (content?.userId && !await aiEnabledFor(content.userId)) return;
    await enqueueLatest("embed-content", { contentId }, `embed:${contentId}`);
  } catch { getLogger().error("Unable to schedule content embedding."); }
}

// The setting itself stops AI use at once; the job removes or rebuilds what is stored.
export async function setAiFeatures(userId: mongoose.Types.ObjectId, enabled: boolean) {
  await UserModel.updateOne({ _id: userId }, { $set: { aiFeaturesEnabled: enabled } });
  const id = userId.toString();
  // A scheduling failure reaches the user, so stored vectors are never silently kept after opting out.
  await (enabled
    ? enqueueLatest("embed-library", { userId: id }, `embed-library:${id}`)
    : enqueueLatest("purge-embeddings", { userId: id }, `purge-embeddings:${id}`));
}
function ownerId(payload: Payload) {
  if (typeof payload.userId !== "string" || !mongoose.isObjectIdOrHexString(payload.userId)) throw new Error("Invalid embedding job");
  return new mongoose.Types.ObjectId(payload.userId);
}
export async function purgeEmbeddings(payload: Payload) {
  const userId = ownerId(payload);
  // AI features may have been turned back on while this job waited.
  if (await aiEnabledFor(userId)) return;
  await EmbeddingModel.deleteMany({ userId });
  vectorIndex.invalidate(userId);
}
// Covers every way an account can be deleted, including directly in the database.
export async function purgeOrphanedEmbeddings() {
  const orphans = await EmbeddingModel.aggregate<{ _id: mongoose.Types.ObjectId }>([
    { $group: { _id: "$userId" } },
    { $lookup: { from: UserModel.collection.name, localField: "_id", foreignField: "_id", pipeline: [{ $project: { _id: 1 } }], as: "owner" } },
    { $match: { "owner.0": { $exists: false } } }, { $project: { _id: 1 } },
  ]);
  for (const { _id } of orphans) await purgeEmbeddings({ userId: _id.toString() });
}
const librarySpacingMs = 3000;
export async function embedLibrary(payload: Payload) {
  const userId = ownerId(payload), start = Date.now();
  let enqueued = 0;
  for await (const { _id } of ContentModel.find({ userId }).select("_id").sort({ _id: 1 }).lean().cursor()) {
    if (!await aiEnabledFor(userId)) return;
    const contentId = _id.toString();
    // Items still being enriched are embedded when that finishes.
    if (await JobModel.exists({ dedupeKey: `enrich:${contentId}`, status: { $in: ["queued", "running"] } })) continue;
    if (await enqueue("embed-content", { contentId }, { dedupeKey: `embed:${contentId}`, runAt: new Date(start + enqueued * librarySpacingMs) })) enqueued++;
  }
}
export async function deleteEmbedding(contentId: mongoose.Types.ObjectId) {
  const deleted = await EmbeddingModel.findOneAndDelete({ contentId }).select("userId").lean();
  if (deleted) vectorIndex.invalidate(deleted.userId);
}

// Outages and quotas say nothing about the item, so they do not use up its attempts.
const outageDelays: Partial<Record<EmbeddingFailure, number>> = {
  missing_key: 3600000, rate_limited: 5 * 60000, circuit_open: 60000, provider_busy: 60000, timeout: 60000, network: 60000,
};
const rejectedDelay = 15 * 60000;
let nextCallAt = 0;
async function embedDocument(text: string, spacingMs: number) {
  // The worker runs one job at a time; the gap also keeps a long backfill under per-minute limits.
  const wait = nextCallAt - Date.now();
  if (wait > 0) await new Promise(done => setTimeout(done, wait));
  let called = true;
  try {
    const [vector] = await embeddings.embed([text], { taskType: "document" });
    return vector!;
  } catch (error) {
    if (!(error instanceof EmbeddingError)) throw error;
    // Without a key nothing was sent, so waiting would only hold up other jobs.
    called = error.reason !== "missing_key";
    const delay = outageDelays[error.reason];
    throw new RetryLaterError(delay ?? rejectedDelay, delay === undefined);
  } finally { if (called) nextCallAt = Date.now() + spacingMs; }
}

export async function embedContent(payload: Payload, { spacingMs = 1000 } = {}) {
  if (typeof payload.contentId !== "string" || !mongoose.isObjectIdOrHexString(payload.contentId)) throw new Error("Invalid embedding job");
  const contentId = new mongoose.Types.ObjectId(payload.contentId);
  const { model, dims } = embeddings;
  // Read again after each write: the item may have been edited or deleted during the request.
  for (let pass = 0; pass < 3; pass++) {
    const content = await ContentModel.findById(contentId).select("userId title link notes intent why meta tags")
      .populate<{ tags: PopulatedTag[] }>("tags", "title").lean();
    if (!content?.userId || !await aiEnabledFor(content.userId)) return deleteEmbedding(contentId);
    const text = documentText({ ...content, tagTitles: content.tags?.map(tag => tag.title) ?? [] });
    const hash = inputHash(text, model, dims);
    if (await EmbeddingModel.exists({ contentId, inputHash: hash })) return;
    const vector = await embedDocument(text, spacingMs);
    await EmbeddingModel.updateOne({ contentId }, { $set: { userId: content.userId, model, dims, vector: encodeVector(vector), inputHash: hash } }, { upsert: true });
    vectorIndex.invalidate(content.userId);
  }
  throw new RetryLaterError(5000, false);
}
