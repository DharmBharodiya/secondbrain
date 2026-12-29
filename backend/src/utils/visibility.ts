import type { Types } from "mongoose";
import { ContentModel } from "../db.js";

export type Sharing = "public" | "private";
/** Sets the exact value. False if the user has no such item. */
export async function setContentVisibility(owned: { _id: Types.ObjectId; userId: Types.ObjectId }, sharing: Sharing) {
  // Setting the value it already has is not an edit, so it leaves updatedAt alone.
  const { matchedCount } = await ContentModel.updateOne({ ...owned, sharing: { $ne: sharing } }, { $set: { sharing } });
  return matchedCount > 0 || !!await ContentModel.exists(owned);
}
