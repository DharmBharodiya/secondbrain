import { hasIndex, type Migration } from "./runner.js";

const indexes = [
  { collection: "contents", name: "content_owner_next_revisit", key: { userId: 1, nextRevisitAt: 1 }, options: {} },
  { collection: "contents", name: "content_owner_archived", key: { userId: 1, archivedAt: 1 }, options: {} },
  { collection: "revisit_days", name: "revisit_days_owner_date", key: { userId: 1, date: 1 }, options: { unique: true } },
  { collection: "revisit_days", name: "revisit_days_ttl", key: { createdAt: 1 }, options: { expireAfterSeconds: 7 * 24 * 60 * 60 } },
] as const;

// Existing items and users need no new values: a missing field means the same as null or the default.
// Adds only what the previous version ignores, so it can run while that version is serving traffic.
export const revisitMigration: Migration = {
  id: "015-revisit",
  async plan(db, direction): Promise<Record<string, number>> {
    const existing = (await Promise.all(indexes.map(index => hasIndex(db, index.collection, index.name)))).filter(Boolean).length;
    return direction === "down" ? { indexesToDrop: existing } : { indexesToCreate: indexes.length - existing };
  },
  async up(db) {
    for (const { collection, name, key, options } of indexes) await db.collection(collection).createIndex(key, { name, ...options });
  },
  async down(db) {
    // Keeps the field values, so applying it again loses no decisions.
    for (const { collection, name } of indexes) if (await hasIndex(db, collection, name)) await db.collection(collection).dropIndex(name);
  },
};
