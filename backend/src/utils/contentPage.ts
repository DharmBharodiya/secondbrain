import mongoose from "mongoose";
import { ContentModel, StarModel } from "../db.js";
import { contentProjection, toContentDTO, type PopulatedTag } from "./contentDTO.js";
import { page } from "./pagination.js";

// Last opened first, as one short list without further pages.
export async function readRecentlyOpened(userId: mongoose.Types.ObjectId, limit: number) {
  const rows = await ContentModel.find({ userId, lastOpenedAt: { $ne: null } }).sort({ lastOpenedAt: -1, _id: -1 }).limit(limit)
    .select(contentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean();
  const stars = await StarModel.find({ userId, contentId: { $in: rows.map(item => item._id) } }).select("contentId").lean();
  return { contents: rows.map(toContentDTO), nextCursor: null, starredIds: stars.map(star => star.contentId!.toString()) };
}

export async function readContentPage(filter: Record<string, unknown> & { userId: mongoose.Types.ObjectId }, limit: number, starred = false) {
  if (!starred) {
    const rows = await ContentModel.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1)
      .select(contentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean();
    const result = page(rows, limit);
    const stars = await StarModel.find({ userId: filter.userId, contentId: { $in: result.contents.map(item => item._id) } }).select("contentId").lean();
    return { contents: result.contents.map(toContentDTO), nextCursor: result.nextCursor, starredIds: stars.map(star => star.contentId!.toString()) };
  }
  // Join in MongoDB: do not pull an unbounded array of starred IDs into the API process.
  const rows = await ContentModel.aggregate<Parameters<typeof toContentDTO>[0] & { _id: mongoose.Types.ObjectId }>([
    { $match: filter }, { $sort: { createdAt: -1, _id: -1 } },
    { $lookup: { from: "starreds", let: { content: "$_id" }, pipeline: [
      { $match: { userId: filter.userId, $expr: { $eq: ["$contentId", "$$content"] } } }, { $limit: 1 },
    ], as: "star" } },
    { $match: { "star.0": { $exists: true } } }, { $limit: limit + 1 },
    { $lookup: { from: "tags", localField: "tags", foreignField: "_id", as: "tags" } },
    { $project: Object.fromEntries(contentProjection.split(" ").map(key => [key, 1])) },
  ]);
  const result = page(rows, limit);
  return { contents: result.contents.map(toContentDTO), nextCursor: result.nextCursor, starredIds: result.contents.map(item => item._id.toString()) };
}
