import type { Migration } from "./runner.js";
import { hasIndex } from "./runner.js";

const queryIndexes = [["contents", "content_owner_created_id"], ["contents", "content_owner_public_created"], ["comments", "comments_board_created"]] as const;
const existingConstraints = [["users", "username_1"], ["tags", "title_1"], ["links", "userId_1"]] as const;

export const indexesMigration: Migration = {
  id: "003-indexes",
  async plan(db, direction): Promise<Record<string, number>> {
    const indexes = direction === "up" ? [...queryIndexes, ...existingConstraints] : queryIndexes;
    const found = await Promise.all(indexes.map(([collection, name]) => hasIndex(db, collection, name)));
    return direction === "up" ? { indexesToCreate: found.filter(exists => !exists).length }
      : { indexesToDrop: found.filter(Boolean).length };
  },
  async up(db) {
    // Preserve existing schema uniqueness on a fresh production DB with autoIndex disabled.
    await db.collection("users").createIndex({ username: 1 }, { unique: true });
    await db.collection("tags").createIndex({ title: 1 }, { unique: true });
    await db.collection("links").createIndex({ userId: 1 }, { unique: true });
    await db.collection("contents").createIndex({ userId: 1, createdAt: -1, _id: -1 }, { name: "content_owner_created_id" });
    await db.collection("contents").createIndex({ userId: 1, sharing: 1, createdAt: -1 }, { name: "content_owner_public_created" });
    await db.collection("comments").createIndex({ shareId: 1, createdAt: 1 }, { name: "comments_board_created" });
  },
  async down(db) {
    await db.collection("contents").dropIndex("content_owner_created_id");
    await db.collection("contents").dropIndex("content_owner_public_created");
    await db.collection("comments").dropIndex("comments_board_created");
  },
};
