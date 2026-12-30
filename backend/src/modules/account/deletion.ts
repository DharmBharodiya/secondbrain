import mongoose from "mongoose";
import { AccountDeletionModel, CommentModel, ContentModel, ConversationModel, EchoDismissalModel, EmbeddingModel, JobModel, LinkModel, PersonalTokenModel, RevisitDayModel, StarModel, TrailModel, UserModel } from "../../db.js";
import { enqueue, type Payload } from "../../jobs/queue.js";
import { getLogger } from "../../logger.js";
import { deleteAsset } from "../../utils/assets.js";
import { deleteOrphanTags } from "../../utils/tags.js";
import { vectorIndex } from "../search/vectorIndex.js";

export const DELETE_CONFIRMATION = "delete my account";
const jobType = "delete-account";
// Requests accepted just before the deletion, such as an upload, finish before their data is collected.
const graceMs = 60000;
const batchSize = 100;
const assetConcurrency = 10;

async function scheduleAccountDeletion(userId: string) {
  await enqueue(jobType, { userId }, { dedupeKey: `${jobType}:${userId}`, runAt: new Date(Date.now() + graceMs) });
}

async function logDeletion(userId: mongoose.Types.ObjectId, deletedAt: Date) {
  await AccountDeletionModel.updateOne({ userId }, { $setOnInsert: { deletedAt } }, { upsert: true });
}

// The mark alone closes the account: sign-in, tokens, the public board and AI use all check it.
export async function requestAccountDeletion(userId: mongoose.Types.ObjectId) {
  const deletedAt = new Date();
  await UserModel.updateOne({ _id: userId, deletedAt: null }, { $set: { deletedAt }, $inc: { tokenVersion: 1 } });
  // Logged only after the mark, so the log never names an account that is still open. The job logs it if this fails.
  await logDeletion(userId, deletedAt).catch(() => {
    getLogger().error({ event: "account_deletion_not_logged" }, "Unable to log account deletion; the job will retry.");
  });
  // The account is already closed, so a scheduling failure is left to the sweep.
  await scheduleAccountDeletion(userId.toString()).catch(() => {
    getLogger().error({ event: "account_deletion_not_scheduled" }, "Unable to schedule account deletion; the sweep will retry.");
  });
}

// Recovers deletions that were never scheduled or that used up their attempts.
export async function resumeAccountDeletions() {
  for (const { _id } of await UserModel.find({ deletedAt: { $ne: null } }).select("_id").lean()) await scheduleAccountDeletion(_id.toString());
}

async function deleteContentBatch(userId: mongoose.Types.ObjectId) {
  const items = await ContentModel.find({ userId }).select("imagePublicId imageResourceType tags").limit(batchSize).lean();
  if (!items.length) return false;
  const ids = items.map(item => item._id);
  const assets = items.filter(item => item.imagePublicId);
  // Failures are recorded and retried separately, so they do not hold up the account.
  for (let start = 0; start < assets.length; start += assetConcurrency) {
    const handled = await Promise.all(assets.slice(start, start + assetConcurrency).map(item => deleteAsset(item.imagePublicId!, item.imageResourceType || "image")));
    // Keep the items, which hold the only other copy of the image IDs, until this job is retried.
    if (handled.includes(false)) throw new Error("Unable to record a failed asset deletion");
  }
  await StarModel.deleteMany({ contentId: { $in: ids } });
  await EmbeddingModel.deleteMany({ contentId: { $in: ids } });
  await JobModel.deleteMany({ "payload.contentId": { $in: ids.map(String) } });
  // Copies kept so that migrations 001 and 004 can be rolled back.
  await ContentModel.db.collection("migration_001_stars_backup").deleteMany({ contentId: { $in: ids } });
  await ContentModel.db.collection("migration_004_assets_backup").deleteMany({ _id: { $in: ids } });
  // Last, because a retry finds everything above through the items.
  await ContentModel.deleteMany({ _id: { $in: ids }, userId });
  // Tags still used by this user's next batch or by anyone else are kept. The sweep covers an interruption here.
  await deleteOrphanTags([...new Map(items.flatMap(item => item.tags ?? []).map(id => [String(id), id])).values()]);
  return true;
}

// Every step can be repeated, so a retry continues from wherever the last attempt stopped.
export async function deleteAccount(payload: Payload) {
  if (typeof payload.userId !== "string" || !mongoose.isObjectIdOrHexString(payload.userId)) throw new Error("Invalid account deletion job");
  const userId = new mongoose.Types.ObjectId(payload.userId);
  const user = await UserModel.findById(userId).select("deletedAt").lean();
  // Never touch an account whose owner did not ask for this.
  if (user && !user.deletedAt) throw new Error("Account is not marked for deletion");
  if (user?.deletedAt) await logDeletion(userId, user.deletedAt);

  while (await deleteContentBatch(userId)) { /* next batch */ }
  await StarModel.deleteMany({ userId });
  await CommentModel.deleteMany({ userId });
  // Everyone's comments on the board, before the link that identifies it.
  const boards = await LinkModel.find({ userId }).select("hash").lean();
  await CommentModel.deleteMany({ shareId: { $in: boards.flatMap(board => board.hash ? [board.hash] : []) } });
  await LinkModel.deleteMany({ userId });
  // An answer that outlasts the grace period can still save one; the sweep removes it.
  await ConversationModel.deleteMany({ userId });
  await EchoDismissalModel.deleteMany({ userId });
  await RevisitDayModel.deleteMany({ userId });
  await TrailModel.deleteMany({ userId });
  await PersonalTokenModel.deleteMany({ userId });
  await EmbeddingModel.deleteMany({ userId });
  vectorIndex.invalidate(userId);
  await ContentModel.db.collection("migration_001_stars_backup").deleteMany({ userId });
  // The active deletion job stays for the worker to acknowledge; it expires a week after finishing.
  await JobModel.deleteMany({ "payload.userId": payload.userId, $or: [{ type: { $ne: jobType } }, { status: "failed" }] });
  // Last: until now the username stays reserved and the sweep can find an unfinished deletion.
  await UserModel.deleteOne({ _id: userId, deletedAt: { $ne: null } });
}
