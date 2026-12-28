import type { Types } from "mongoose";
import { ContentModel, EchoDismissalModel } from "../../db.js";

// Stored in a fixed order, so a pair is one record whichever item it was dismissed from.
const ordered = (one: Types.ObjectId, two: Types.ObjectId) => one.toString() < two.toString() ? { a: one, b: two } : { a: two, b: one };
const involving = (userId: Types.ObjectId, contentId: Types.ObjectId) => ({ userId, $or: [{ a: contentId }, { b: contentId }] });

/** Returns false unless the user owns both items. */
export async function dismissEcho(userId: Types.ObjectId, contentId: Types.ObjectId, otherId: Types.ObjectId) {
  if (await ContentModel.countDocuments({ userId, _id: { $in: [contentId, otherId] } }) !== 2) return false;
  await EchoDismissalModel.updateOne({ userId, ...ordered(contentId, otherId) }, { $setOnInsert: { createdAt: new Date() } }, { upsert: true });
  return true;
}
export async function dismissedWith(userId: Types.ObjectId, contentId: Types.ObjectId) {
  const rows = await EchoDismissalModel.find(involving(userId, contentId)).select("a b").lean();
  return rows.map(({ a, b }) => (a.equals(contentId) ? b : a).toString());
}
export async function deleteDismissalsOf(userId: Types.ObjectId, contentId: Types.ObjectId) {
  await EchoDismissalModel.deleteMany(involving(userId, contentId));
}
export async function exportDismissals(userId: Types.ObjectId) {
  const rows = await EchoDismissalModel.find({ userId }).sort({ createdAt: -1, _id: -1 }).lean();
  return rows.map(({ a, b, createdAt }) => ({ itemIds: [a.toString(), b.toString()], createdAt: createdAt.toISOString() }));
}
