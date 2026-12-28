import { hasIndex, type Migration } from "./runner.js";
const collection = "account_deletions", name = "account_deletions_ttl";
export const accountDeletionsMigration: Migration = {
  id: "012-account-deletions",
  async plan(db, direction): Promise<Record<string, number>> {
    const exists = await hasIndex(db, collection, name);
    return direction === "up" ? { indexesToCreate: Number(!exists) } : { indexesToDrop: Number(exists) };
  },
  async up(db) { await db.collection(collection).createIndex({ deletedAt: 1 }, { name, expireAfterSeconds: 60 * 86400 }); },
  // Entries stay, because backups made before a deletion can still be restored.
  async down(db) { if (await hasIndex(db, collection, name)) await db.collection(collection).dropIndex(name); },
};
