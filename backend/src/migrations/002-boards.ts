import type { Db, Migration } from "./runner.js";

async function duplicates(db: Db) {
  const groups = await db.collection("links").aggregate([
    { $group: { _id: "$hash", count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $count: "groups" },
  ]).toArray();
  return Number(groups[0]?.groups ?? 0);
}
export const boardsMigration: Migration = {
  id: "002-boards",
  async plan(db, direction) {
    return direction === "down" ? { indexesToDrop: 1 }
      : { blockingDuplicates: await duplicates(db), indexesToCreate: 1 };
  },
  async up(db) {
    if (await duplicates(db)) throw new Error("Board hash duplicates exist; resolve manually before migration");
    await db.collection("links").createIndex({ hash: 1 }, { unique: true, name: "board_hash_unique" });
  },
  async down(db) {
    await db.collection("links").dropIndex("board_hash_unique");
  },
};
