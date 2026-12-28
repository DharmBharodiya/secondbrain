import type { Types } from "mongoose";
import { ContentModel, TagModel } from "../db.js";

// A request marks its tags as used just before it saves the item that refers to them.
// Cleanup skips tags marked this recently, so it never removes one that is about to be referenced.
const graceMs = 60000;
const batchSize = 200;

// Returns the tags' IDs in the given order, creating those that do not exist yet.
export async function useTags(titles: string[]) {
  const ids: Types.ObjectId[] = [];
  for (const title of titles) {
    const tag = await TagModel.findOneAndUpdate({ title }, { $set: { usedAt: new Date() } }, { upsert: true, returnDocument: "after" });
    ids.push(tag._id);
  }
  return ids;
}

async function deleteOrphans(ids: Types.ObjectId[]) {
  // Taken before looking for references: a tag used after this moment no longer matches the delete below.
  const cutoff = new Date(Date.now() - graceMs);
  const used = new Set((await ContentModel.distinct("tags", { tags: { $in: ids } })).map(String));
  await TagModel.deleteMany({ _id: { $in: ids.filter(id => !used.has(String(id))) }, usedAt: { $not: { $gt: cutoff } } });
}

export async function deleteOrphanTags(ids: Types.ObjectId[]) {
  for (let start = 0; start < ids.length; start += batchSize) await deleteOrphans(ids.slice(start, start + batchSize));
}

// Checks one batch, those checked longest ago first, so repeated sweeps get through every tag.
export async function sweepOrphanTags(limit = batchSize) {
  const ids = (await TagModel.find().sort({ checkedAt: 1, _id: 1 }).limit(limit).select("_id").lean()).map(tag => tag._id);
  if (!ids.length) return;
  await TagModel.updateMany({ _id: { $in: ids } }, { $set: { checkedAt: new Date() } });
  await deleteOrphans(ids);
}
