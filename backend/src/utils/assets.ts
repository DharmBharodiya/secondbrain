import cloudinary from "../config/cloudinary.js";
import { AssetDeletionModel } from "../db.js";
import { enqueue, type Payload } from "../jobs/queue.js";
import { RetryLaterError } from "../jobs/retryLater.js";
import { getLogger } from "../logger.js";

const jobType = "delete-asset";
const minute = 60000, day = 24 * 60 * minute;
const firstRetryMs = 5 * minute, maxRetryMs = day, giveUpMs = 7 * day;

async function destroy(publicId: string, resourceType: string) {
  const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true });
  if (result.result !== "ok" && result.result !== "not found") throw new Error("Asset deletion was not confirmed");
}
function scheduleRetry(id: string, runAt: Date) {
  return enqueue(jobType, { assetDeletionId: id }, { dedupeKey: `${jobType}:${id}`, runAt });
}

// Never throws. False means the asset was neither deleted nor recorded for a retry.
export async function deleteAsset(publicId: string, resourceType = "image", requestId?: string) {
  const fields = { publicId, resourceType, requestId };
  try { await destroy(publicId, resourceType); return true; }
  catch {
    // Do not log provider payloads, which may include credentials or signed URLs.
    getLogger().error({ event: "asset_cleanup_failed", ...fields }, "Asset cleanup failed; it will be retried");
  }
  const id = `${resourceType}:${publicId}`, now = new Date(), nextAttemptAt = new Date(now.getTime() + firstRetryMs);
  try {
    await AssetDeletionModel.updateOne({ _id: id }, { $setOnInsert: { publicId, resourceType, status: "pending", attempts: 1, firstFailedAt: now, nextAttemptAt } }, { upsert: true });
  } catch {
    getLogger().error({ event: "asset_cleanup_not_recorded", ...fields }, "Unable to record a failed asset deletion");
    return false;
  }
  // The record is enough: the sweep queues it if this fails.
  await scheduleRetry(id, nextAttemptAt).catch(() => { getLogger().error({ event: "asset_retry_not_scheduled", ...fields }, "Unable to schedule an asset deletion; the sweep will retry"); });
  return true;
}

export async function retryAssetDeletion(payload: Payload, now = new Date()) {
  if (typeof payload.assetDeletionId !== "string") throw new Error("Invalid asset deletion job");
  const pending = await AssetDeletionModel.findOne({ _id: payload.assetDeletionId, status: "pending" }).lean();
  if (!pending) return;
  const { _id, publicId, resourceType, attempts } = pending;
  try { await destroy(publicId, resourceType); }
  catch {
    const left = pending.firstFailedAt.getTime() + giveUpMs - now.getTime();
    if (left <= 0) {
      await AssetDeletionModel.updateOne({ _id }, { $set: { status: "failed" }, $inc: { attempts: 1 } });
      getLogger().error({ event: "asset_deletion_abandoned", publicId, resourceType, attempts: attempts + 1 }, "Gave up deleting an asset; remove it by hand");
      return;
    }
    // 5, 10, 20 minutes and so on up to a day, with the last attempt at the deadline.
    const delay = Math.min(firstRetryMs * 2 ** Math.min(attempts, 20), maxRetryMs, left);
    await AssetDeletionModel.updateOne({ _id }, { $set: { nextAttemptAt: new Date(now.getTime() + delay) }, $inc: { attempts: 1 } });
    // This record decides when to stop, not the job's own limit of a few attempts.
    throw new RetryLaterError(delay, false);
  }
  await AssetDeletionModel.deleteOne({ _id });
}

// Recovers records whose job was never queued. Those with an active job are left alone by its key.
export async function resumeAssetDeletions(now = new Date()) {
  const overdue = await AssetDeletionModel.find({ status: "pending", nextAttemptAt: { $lte: now } }).sort({ nextAttemptAt: 1 }).limit(100).select("_id").lean();
  for (const { _id } of overdue) await scheduleRetry(_id, now);
}
