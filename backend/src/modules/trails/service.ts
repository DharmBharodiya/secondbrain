import type { Types } from "mongoose";
import { TrailModel } from "../../db.js";

const trailPath = (slug: string) => "/t/" + slug;

/** Removes a deleted item from its owner's trails. That is not an edit, so updatedAt stays unchanged. */
export async function forgetInTrails(userId: Types.ObjectId, contentId: Types.ObjectId) {
  await TrailModel.updateMany({ userId, "steps.contentId": contentId }, { $pull: { steps: { contentId } } }, { timestamps: false });
}

export async function exportTrails(userId: Types.ObjectId) {
  const rows = await TrailModel.find({ userId }).sort({ updatedAt: -1, _id: -1 }).lean();
  return rows.map(row => ({
    title: row.title, description: row.description, visibility: row.visibility, path: trailPath(row.slug),
    steps: row.steps.map(({ contentId, note }) => ({ itemId: contentId.toString(), note })),
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), publishedAt: row.publishedAt?.toISOString() ?? null,
  }));
}
