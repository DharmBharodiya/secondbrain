import { hasIndex, type Migration } from "./runner.js";

const indexes = [
  { name: "personal_tokens_hash", key: { tokenHash: 1 }, options: { unique: true } },
  { name: "personal_tokens_owner", key: { userId: 1 }, options: {} },
] as const;

// Adds only what the previous version ignores, so it can run while that version is serving traffic.
export const personalTokensMigration: Migration = {
  id: "017-personal-tokens",
  async plan(db, direction): Promise<Record<string, number>> {
    const existing = (await Promise.all(indexes.map(index => hasIndex(db, "personal_tokens", index.name)))).filter(Boolean).length;
    return direction === "down" ? { indexesToDrop: existing } : { indexesToCreate: indexes.length - existing };
  },
  async up(db) {
    for (const { name, key, options } of indexes) await db.collection("personal_tokens").createIndex(key, { name, ...options });
  },
  async down(db) {
    // Keeps the tokens, so applying it again does not disconnect anyone's apps.
    for (const { name } of indexes) if (await hasIndex(db, "personal_tokens", name)) await db.collection("personal_tokens").dropIndex(name);
  },
};
