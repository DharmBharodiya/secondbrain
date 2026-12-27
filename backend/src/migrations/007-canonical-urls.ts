import type { Types } from "mongoose";
import { canonicalizeUrl } from "../shared/urls.js";
import { hasIndex, type Db, type Migration } from "./runner.js";

const indexName = "content_owner_canonical";
interface Candidate { _id: Types.ObjectId; link: string; canonicalUrl?: string | null }
const missing = { $in: [null, ""] };

async function* candidates(db: Db) {
  const items = db.collection<Candidate>("contents").find({ link: { $type: "string", $ne: "" }, canonicalUrl: missing },
    { projection: { _id: 1, link: 1 } });
  for await (const item of items) {
    let canonicalUrl = "";
    try { canonicalUrl = canonicalizeUrl(item.link); } catch { /* Counted by plan; the stored link is left for its owner to fix. */ }
    yield { item, canonicalUrl };
  }
}

export const canonicalUrlsMigration: Migration = {
  id: "007-canonical-urls",
  async plan(db, direction): Promise<Record<string, number>> {
    const indexed = await hasIndex(db, "contents", indexName);
    if (direction === "down") return { indexesToDrop: Number(indexed) };
    let itemsToBackfill = 0, invalidLinks = 0;
    for await (const { canonicalUrl } of candidates(db)) if (canonicalUrl) itemsToBackfill++; else invalidLinks++;
    return { itemsToBackfill, invalidLinks, indexesToCreate: Number(!indexed) };
  },
  async up(db) {
    const contents = db.collection<Candidate>("contents");
    for await (const { item, canonicalUrl } of candidates(db)) {
      // Match the inspected link so a concurrent edit keeps its own canonical URL.
      if (canonicalUrl) await contents.updateOne({ _id: item._id, link: item.link, canonicalUrl: missing }, { $set: { canonicalUrl } });
    }
    // Deliberately not unique: users may save the same link more than once.
    await contents.createIndex({ userId: 1, canonicalUrl: 1 }, { name: indexName });
  },
  async down(db) {
    // Derived values are harmless to older versions, so only the index is removed.
    if (await hasIndex(db, "contents", indexName)) await db.collection("contents").dropIndex(indexName);
  },
};
