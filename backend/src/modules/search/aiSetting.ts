import type { Types } from "mongoose";
import { UserModel } from "../../db.js";

export const aiFeaturesOn = (user: { aiFeaturesEnabled?: boolean | null }) => user.aiFeaturesEnabled !== false;
// A missing or deleted account counts as off, so nothing is sent for items that have lost their owner.
export async function aiEnabledFor(userId: Types.ObjectId) {
  const user = await UserModel.findById(userId).select("aiFeaturesEnabled deletedAt").lean();
  return !!user && !user.deletedAt && aiFeaturesOn(user);
}
