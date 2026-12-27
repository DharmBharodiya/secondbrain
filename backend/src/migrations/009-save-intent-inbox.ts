import { hasIndex, type Migration } from "./runner.js";

const indexes = [
  { name: "content_owner_triaged_created", key: { userId: 1, triagedAt: 1, createdAt: -1 } },
  { name: "content_owner_intent_created", key: { userId: 1, intent: 1, createdAt: -1 } },
] as const;
// Only absent fields are legacy. An explicit null is a new item waiting in the Inbox.
const untriaged = { triagedAt: { $exists: false } };
const uncounted = { openCount: { $exists: false } };

export const saveIntentInboxMigration: Migration = {
  id: "009-save-intent-inbox",
  async plan(db, direction): Promise<Record<string, number>> {
    const found = await Promise.all(indexes.map(index => hasIndex(db, "contents", index.name)));
    if (direction === "down") return { indexesToDrop: found.filter(Boolean).length };
    const contents = db.collection("contents");
    return {
      itemsToTriage: await contents.countDocuments(untriaged),
      openCountsToSet: await contents.countDocuments(uncounted),
      indexesToCreate: found.filter(exists => !exists).length,
    };
  },
  async up(db) {
    const contents = db.collection("contents");
    // Items without a creation date use the timestamp inside their ID.
    await contents.updateMany(untriaged, [{ $set: { triagedAt: { $ifNull: ["$createdAt", { $toDate: "$_id" }] } } }]);
    await contents.updateMany(uncounted, { $set: { openCount: 0 } });
    for (const { name, key } of indexes) await contents.createIndex(key, { name });
  },
  async down(db) {
    // Older versions ignore these fields; keeping them preserves intents and open history.
    for (const { name } of indexes) if (await hasIndex(db, "contents", name)) await db.collection("contents").dropIndex(name);
  },
};
