import { Types } from "mongoose";
import { ContentModel, TrailModel, UserModel } from "../../db.js";
import type { PrivateItem, PublicTrailSummary, Trail, TrailStep, TrailSummary, TrailVisibility } from "../../shared/trails.js";
import { publicContentProjection, toPublicContentDTO, type PopulatedTag } from "../../utils/contentDTO.js";
import { generateBoardSlug as generateSlug } from "../../utils/utils.js";
import { setContentVisibility } from "../../utils/visibility.js";
import { toCitedItem } from "../ask/conversations.js";

export interface StepInput { contentId: Types.ObjectId; note: string }
interface StoredTrail {
  _id: Types.ObjectId; userId: Types.ObjectId; title: string; description: string; slug: string; visibility: TrailVisibility;
  steps: StepInput[]; createdAt: Date; updatedAt: Date; publishedAt?: Date | null;
}
const trailPath = (slug: string) => "/t/" + slug;

const summary = (row: Omit<StoredTrail, "description" | "steps" | "userId">, stepCount: number): TrailSummary => ({
  id: row._id.toString(), title: row.title, slug: row.slug, visibility: row.visibility, stepCount,
  createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), publishedAt: row.publishedAt?.toISOString() ?? null,
});
// Steps are always matched against the owner's current items, whatever the trail refers to.
async function toTrail(row: StoredTrail): Promise<Trail> {
  const rows = await ContentModel.find({ userId: row.userId, _id: { $in: row.steps.map(step => step.contentId) } })
    .select("title type link imageUrl meta archivedAt sharing").lean();
  const items = new Map(rows.map(item => [item._id.toString(), item]));
  const steps = row.steps.flatMap(({ contentId, note }): TrailStep[] => {
    const item = items.get(contentId.toString());
    return item ? [{ contentId: contentId.toString(), note, item: toCitedItem(item), sharing: item.sharing === "public" ? "public" : "private" }] : [];
  });
  return { ...summary(row, steps.length), description: row.description, steps };
}
async function countSteps<T extends { steps: { contentId: Types.ObjectId }[] }>(userId: Types.ObjectId, trails: T[], filter: { sharing?: "public" } = {}) {
  const ids = new Set(trails.flatMap(trail => trail.steps.map(step => step.contentId.toString())));
  const rows = ids.size ? await ContentModel.find({ ...filter, userId, _id: { $in: [...ids] } }).select("_id").lean() : [];
  const counted = new Set(rows.map(row => row._id.toString()));
  return trails.map(trail => ({ trail, stepCount: trail.steps.filter(step => counted.has(step.contentId.toString())).length }));
}

export async function listTrails(userId: Types.ObjectId) {
  const rows = await TrailModel.find({ userId }).sort({ updatedAt: -1, _id: -1 })
    .select("title slug visibility steps.contentId createdAt updatedAt publishedAt").lean();
  return (await countSteps(userId, rows)).map(({ trail, stepCount }) => summary(trail, stepCount));
}
/** Which of these the user does not have. Someone else's items look exactly like ones that do not exist. */
export async function unknownItems(userId: Types.ObjectId, ids: Types.ObjectId[]) {
  const rows = await ContentModel.find({ userId, _id: { $in: ids } }).select("_id").lean();
  const found = new Set(rows.map(row => row._id.toString()));
  return ids.map(String).filter(id => !found.has(id));
}
export async function createTrail(userId: Types.ObjectId, fields: { title: string; description: string; steps: StepInput[] }) {
  return toTrail((await TrailModel.create({ ...fields, userId, slug: generateSlug() })).toObject());
}

// Each of these returns null if the user has no such trail.
interface Owned { _id: Types.ObjectId; userId: Types.ObjectId }
export async function readTrail(owned: Owned) {
  const row = await TrailModel.findOne(owned).lean();
  return row && toTrail(row);
}
export async function updateTrail(owned: Owned, fields: { title?: string; description?: string } | { steps: StepInput[] }) {
  const row = await TrailModel.findOneAndUpdate(owned, { $set: fields }, { returnDocument: "after" }).lean();
  return row && toTrail(row);
}
export async function deleteTrail(owned: Owned) {
  return (await TrailModel.deleteOne(owned)).deletedCount > 0;
}

export async function unpublishTrail(owned: Owned) {
  await TrailModel.updateOne({ ...owned, visibility: { $ne: "private" } }, { $set: { visibility: "private", publishedAt: null } });
  return readTrail(owned);
}
/**
 * Publishes only if every item is public. `makePublic` names the private items the owner agreed to make public;
 * if any other item is private, nothing changes at all.
 */
export async function publishTrail(owned: Owned, makePublic: string[], now = new Date()): Promise<{ trail: Trail } | { privateItems: PrivateItem[] } | null> {
  const trail = await readTrail(owned);
  if (!trail) return null;
  const hidden = trail.steps.filter(step => step.sharing !== "public");
  if (hidden.some(step => !makePublic.includes(step.contentId))) {
    return { privateItems: hidden.map(({ item }) => ({ id: item.id, displayTitle: item.displayTitle })) };
  }
  for (const { contentId } of hidden) await setContentVisibility({ _id: new Types.ObjectId(contentId), userId: owned.userId }, "public");
  await TrailModel.updateOne({ ...owned, visibility: { $ne: "public" } }, { $set: { visibility: "public", publishedAt: now } });
  const published = await readTrail(owned);
  return published && { trail: published };
}

/** What anyone with the link can read. Null if there is no such trail, "private" if it is not published. */
export async function readPublicTrail(slug: string) {
  const trail = await TrailModel.findOne({ slug }).lean();
  const owner = trail && await UserModel.findById(trail.userId).select("username deletedAt").lean();
  if (!trail || !owner || owner.deletedAt) return null;
  if (trail.visibility !== "public") return "private" as const;
  const rows = await ContentModel.find({ userId: trail.userId, sharing: "public", _id: { $in: trail.steps.map(step => step.contentId) } })
    .select(publicContentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean();
  const items = new Map(rows.map(row => [row._id.toString(), toPublicContentDTO(row)]));
  return {
    title: trail.title, description: trail.description, username: owner.username,
    steps: trail.steps.flatMap(({ contentId, note }) => {
      const item = items.get(contentId.toString());
      return item ? [{ item, note }] : [];
    }),
  };
}
export async function listPublicTrails(userId: Types.ObjectId): Promise<PublicTrailSummary[]> {
  const rows = await TrailModel.find({ userId, visibility: "public" }).sort({ updatedAt: -1, _id: -1 }).select("title slug steps.contentId").lean();
  return (await countSteps(userId, rows, { sharing: "public" })).map(({ trail, stepCount }) => ({ title: trail.title, slug: trail.slug, stepCount }));
}
/** In how many published trails an item is. Visitors see it there only while the item itself is public. */
export function countPublicTrailsWith(userId: Types.ObjectId, contentId: Types.ObjectId) {
  return TrailModel.countDocuments({ userId, visibility: "public", "steps.contentId": contentId });
}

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
