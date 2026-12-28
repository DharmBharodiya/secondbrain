import type { Types } from "mongoose";
import { env } from "../config/env.js";
import { ContentModel } from "../db.js";

const inboxStart = () => new Date(Date.now() - env.INBOX_DAYS * 24 * 3600000);

// Older untriaged items simply age out of the Inbox and stay in the Library.
export const inboxFilter = () => ({ triagedAt: null, archivedAt: null, createdAt: { $gte: inboxStart() } });
export function isInInbox(item: { triagedAt?: Date | null; archivedAt?: Date | null; createdAt?: Date }) {
  return !item.triagedAt && !item.archivedAt && !!item.createdAt && item.createdAt >= inboxStart();
}

export interface OwnedContent { _id: Types.ObjectId; userId: Types.ObjectId }
// Keeps the first triage time, and is not an edit, so updatedAt stays unchanged.
export async function markTriaged(owned: OwnedContent) {
  await ContentModel.updateOne({ ...owned, triagedAt: null }, { $set: { triagedAt: new Date() } }, { timestamps: false });
}

const countOpenAfterMs = 10 * 60000;
export async function recordOpen(owned: OwnedContent) {
  const now = new Date();
  // The condition and increment are one atomic update, so simultaneous opens count once.
  const counted = await ContentModel.findOneAndUpdate({
    ...owned, $or: [{ openCountedAt: null }, { openCountedAt: { $lte: new Date(now.getTime() - countOpenAfterMs) } }],
  }, { $set: { openCountedAt: now, lastOpenedAt: now }, $inc: { openCount: 1 } }, { returnDocument: "after", timestamps: false }).lean();
  const content = counted ?? await ContentModel.findOneAndUpdate(owned, { $set: { lastOpenedAt: now } }, { returnDocument: "after", timestamps: false }).lean();
  if (content) await markTriaged(owned);
  return content;
}
