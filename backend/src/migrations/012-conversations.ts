import { hasIndex, type Migration } from "./runner.js";

const indexes = [
  { name: "conversations_owner_recent", key: { userId: 1, updatedAt: -1 }, options: {} },
  { name: "conversations_ttl", key: { updatedAt: 1 }, options: { expireAfterSeconds: 30 * 24 * 60 * 60 } },
] as const;

// Adds only what the previous version ignores, so it can run while that version is serving traffic.
export const conversationsMigration: Migration = {
  id: "012-conversations",
  async plan(db, direction): Promise<Record<string, number>> {
    const existing = (await Promise.all(indexes.map(index => hasIndex(db, "conversations", index.name)))).filter(Boolean).length;
    return direction === "down" ? { indexesToDrop: existing } : { indexesToCreate: indexes.length - existing };
  },
  async up(db) {
    for (const { name, key, options } of indexes) await db.collection("conversations").createIndex(key, { name, ...options });
  },
  async down(db) {
    for (const { name } of indexes) if (await hasIndex(db, "conversations", name)) await db.collection("conversations").dropIndex(name);
  },
};
