import { hasIndex, type Migration } from "./runner.js";

const indexes = [
  { name: "trails_owner_recent", key: { userId: 1, updatedAt: -1 }, options: {} },
  { name: "trails_slug", key: { slug: 1 }, options: { unique: true } },
] as const;

// Adds only what the previous version ignores, so it can run while that version is serving traffic.
export const trailsMigration: Migration = {
  id: "016-trails",
  async plan(db, direction): Promise<Record<string, number>> {
    const existing = (await Promise.all(indexes.map(index => hasIndex(db, "trails", index.name)))).filter(Boolean).length;
    return direction === "down" ? { indexesToDrop: existing } : { indexesToCreate: indexes.length - existing };
  },
  async up(db) {
    for (const { name, key, options } of indexes) await db.collection("trails").createIndex(key, { name, ...options });
  },
  async down(db) {
    // Keeps the trails, so applying it again loses nothing.
    for (const { name } of indexes) if (await hasIndex(db, "trails", name)) await db.collection("trails").dropIndex(name);
  },
};
