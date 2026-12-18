import type { Types } from "mongoose";
import type { Db, Migration } from "./runner.js";
import { parseCloudinaryUrl } from "../utils/cloudinaryUrl.js";
import { getLogger } from "../logger.js";

interface Candidate { _id: Types.ObjectId; imageUrl: string; imagePublicId?: string | null; imageResourceType?: string | null }
interface Backup { _id: Types.ObjectId; assignedId: string; previous: Pick<Candidate, "imagePublicId" | "imageResourceType"> }
const missingId = { $or: [{ imagePublicId: { $exists: false } }, { imagePublicId: null }, { imagePublicId: "" }] };
async function scan(db: Db, report = false) {
  const cloudName = process.env.CLOUD_NAME;
  if (!cloudName) throw new Error("CLOUD_NAME is required for migration 004");
  const candidates = await db.collection<Candidate>("contents").find({
    ...missingId, imageUrl: { $regex: /^https?:\/\/res\.cloudinary\.com\//i },
  }).toArray();
  const parsed = candidates.map(item => ({ item, asset: parseCloudinaryUrl(item.imageUrl, cloudName) }));
  if (report) for (const { item, asset } of parsed) if (!asset) {
    const url = new URL(item.imageUrl);
    getLogger().warn({ contentId: item._id.toString(), url: url.origin + url.pathname }, "004-assets: unparseable Cloudinary URL");
  }
  return parsed;
}
export const assetsMigration: Migration = {
  id: "004-assets",
  async plan(db, direction): Promise<Record<string, number>> {
    if (direction === "down") return { restore: await db.collection("migration_004_assets_backup").countDocuments() };
    const items = await scan(db, true);
    const backfill = items.filter(item => item.asset).length;
    return { candidates: items.length, backfill, unparseable: items.length - backfill };
  },
  async up(db) {
    for (const { item, asset } of await scan(db)) {
      if (!asset) continue;
      const previous: Backup["previous"] = {};
      if (Object.hasOwn(item, "imagePublicId")) previous.imagePublicId = item.imagePublicId ?? null;
      if (Object.hasOwn(item, "imageResourceType")) previous.imageResourceType = item.imageResourceType ?? null;
      await db.collection<Backup>("migration_004_assets_backup").updateOne({ _id: item._id }, {
        $setOnInsert: { _id: item._id, assignedId: asset.publicId, previous },
      }, { upsert: true });
      await db.collection("contents").updateOne({ _id: item._id, ...missingId }, {
        $set: { imagePublicId: asset.publicId, imageResourceType: asset.resourceType },
      });
    }
  },
  async down(db) {
    for await (const backup of db.collection<Backup>("migration_004_assets_backup").find()) {
      const set: Record<string, string | null> = {};
      const unset: Record<string, ""> = {};
      for (const field of ["imagePublicId", "imageResourceType"] as const) {
        if (Object.hasOwn(backup.previous, field)) set[field] = backup.previous[field] ?? null;
        else unset[field] = "";
      }
      await db.collection("contents").updateOne({ _id: backup._id, imagePublicId: backup.assignedId, imageResourceType: "image" }, { $set: set, $unset: unset });
    }
    await db.collection("migration_004_assets_backup").deleteMany({});
  },
};
