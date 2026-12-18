import type { Migration, Db } from "./runner.js";
import { hasIndex } from "./runner.js";

async function removals(db: Db) {
  const duplicateGroups = await db.collection("starreds").aggregate<{ ids: import("mongoose").Types.ObjectId[] }>([
    { $sort: { _id: 1 } },
    { $group: { _id: { userId: "$userId", contentId: "$contentId" }, ids: { $push: "$_id" }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ]).toArray();
  const orphans = await db.collection("starreds").aggregate<{ _id: import("mongoose").Types.ObjectId }>([
    { $lookup: { from: "contents", localField: "contentId", foreignField: "_id", as: "content" } },
    { $match: { content: { $size: 0 } } },
    { $project: { _id: 1 } },
  ]).toArray();
  const duplicates = duplicateGroups.flatMap(group => group.ids.slice(1));
  const ids = [...new Map([...duplicates, ...orphans.map(item => item._id)].map(id => [id.toString(), id])).values()];
  return { ids, duplicates: duplicates.length, orphans: orphans.length };
}

export const starsMigration: Migration = {
  id: "001-stars",
  async plan(db, direction): Promise<Record<string, number>> {
    const exists = await hasIndex(db, "starreds", "stars_user_content_unique");
    if (direction === "down") return { restore: await db.collection("migration_001_stars_backup").countDocuments(), indexesToDrop: Number(exists) };
    const { ids, duplicates, orphans } = await removals(db);
    return { duplicates, orphans, remove: ids.length, indexesToCreate: Number(!exists) };
  },
  async up(db) {
    const { ids } = await removals(db);
    for (const id of ids) {
      const original = await db.collection("starreds").findOne({ _id: id });
      if (original) {
        await db.collection("migration_001_stars_backup").updateOne({ _id: id }, { $setOnInsert: original }, { upsert: true });
        await db.collection("starreds").deleteOne({ _id: id });
      }
    }
    await db.collection("starreds").createIndex({ userId: 1, contentId: 1 }, { unique: true, name: "stars_user_content_unique" });
  },
  async down(db) {
    await db.collection("starreds").dropIndex("stars_user_content_unique");
    for await (const original of db.collection("migration_001_stars_backup").find()) {
      await db.collection("starreds").updateOne({ _id: original._id }, { $setOnInsert: original }, { upsert: true });
    }
    await db.collection("migration_001_stars_backup").deleteMany({});
  },
};
