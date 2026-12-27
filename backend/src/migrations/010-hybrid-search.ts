import type { mongo } from "mongoose";
import { contentTextIndex } from "../modules/search/textIndex.js";
import { countOutdatedTagNames, refreshTagNames } from "./tagNames.js";
import { hasIndex, type Db, type Migration } from "./runner.js";

const embeddingIndexes = [
  { name: "embeddings_owner", key: { userId: 1 }, options: {} },
  { name: "embeddings_content", key: { contentId: 1 }, options: { unique: true } },
] as const;

async function textIndexes(db: Db) {
  if (!await db.listCollections({ name: "contents" }).hasNext()) return [];
  return (await db.collection("contents").indexes()).filter(index => index.key._fts === "text");
}
const isCurrent = (index: mongo.IndexDescriptionInfo) => index.name === contentTextIndex.name;

// Adds only what the previous version ignores, so it can run while that version is serving traffic.
// Embedding jobs are in 011, because the previous version's worker would use up their attempts.
export const hybridSearchMigration: Migration = {
  id: "010-hybrid-search",
  async plan(db, direction): Promise<Record<string, number>> {
    const text = await textIndexes(db);
    const found = await Promise.all(embeddingIndexes.map(index => hasIndex(db, "embeddings", index.name)));
    if (direction === "down") return { indexesToDrop: text.filter(isCurrent).length + found.filter(Boolean).length };
    return {
      tagNamesToSet: await countOutdatedTagNames(db),
      indexesToCreate: (text.some(isCurrent) ? 0 : 1) + found.filter(exists => !exists).length,
      textIndexesToReplace: text.filter(index => !isCurrent(index)).length,
    };
  },
  async up(db) {
    const contents = db.collection("contents");
    await refreshTagNames(db);
    for (const index of await textIndexes(db)) if (!isCurrent(index)) await contents.dropIndex(index.name!);
    await contents.createIndex(contentTextIndex.key, { name: contentTextIndex.name, weights: contentTextIndex.weights });
    for (const { name, key, options } of embeddingIndexes) await db.collection("embeddings").createIndex(key, { name, ...options });
  },
  async down(db) {
    // Embeddings and tag names are derived data that older versions ignore.
    if (await hasIndex(db, "contents", contentTextIndex.name)) await db.collection("contents").dropIndex(contentTextIndex.name);
    for (const { name } of embeddingIndexes) if (await hasIndex(db, "embeddings", name)) await db.collection("embeddings").dropIndex(name);
  },
};
