import mongoose, { type mongo } from "mongoose";
import { embeddings } from "../../config/embeddings.js";
import { env } from "../../config/env.js";
import { ContentModel, EmbeddingModel } from "../../db.js";
import { MAX_ECHOES, type EchoesResponse } from "../../shared/echoes.js";
import type { PopulatedTag } from "../../utils/contentDTO.js";
import { toCitedItem } from "../ask/conversations.js";
import { aiEnabledFor } from "../search/aiSetting.js";
import { vectorIndex, type VectorIndex } from "../search/vectorIndex.js";
import { decodeVector } from "../search/vectors.js";
import { dismissedWith } from "./dismissals.js";
import { echoReason } from "./reason.js";

// Only labels an echo that already passed the threshold, so it does not change which ones appear.
export const CLOSE_SIMILARITY = 0.8;
// A few spare matches, in case a vector outlived its item.
const candidates = MAX_ECHOES + 10;
const fields = "title type link imageUrl meta tags intent canonicalUrl";

interface Dependencies {
  index: VectorIndex; space: { model: string; dims: number }; minScore: number;
  mayUseAi: (userId: mongoose.Types.ObjectId) => Promise<boolean>;
}
export function createEchoService({ index, space: { model, dims }, minScore, mayUseAi }: Dependencies) {
  /** Null if the user has no such item. */
  return async function readEchoes(userId: mongoose.Types.ObjectId, contentId: mongoose.Types.ObjectId): Promise<EchoesResponse | null> {
    const content = await ContentModel.findOne({ _id: contentId, userId }).select(fields).populate<{ tags: PopulatedTag[] }>("tags", "title").lean();
    if (!content) return null;
    if (!await mayUseAi(userId)) return { status: "unavailable", echoes: [] };
    const embedding = await EmbeddingModel.findOne({ contentId, userId, model, dims }).select("vector").lean();
    if (!embedding) return { status: "pending", echoes: [] };

    const [dismissed, archived, sameLink] = await Promise.all([
      dismissedWith(userId, contentId),
      ContentModel.find({ userId, archivedAt: { $ne: null } }).select("_id").lean(),
      content.canonicalUrl ? ContentModel.find({ userId, canonicalUrl: content.canonicalUrl }).select("_id").lean() : [],
    ]);
    const matches = await index.search(userId, decodeVector((embedding.vector as unknown as mongo.Binary).buffer), {
      limit: candidates, minScore, exclude: new Set([contentId.toString(), ...dismissed, ...[...archived, ...sameLink].map(item => item._id.toString())]),
    });
    // The owner filter applies again here, whatever the index returned.
    const rows = await ContentModel.find({ userId, archivedAt: null, _id: { $in: matches.map(match => new mongoose.Types.ObjectId(match.contentId)) } })
      .select(fields).populate<{ tags: PopulatedTag[] }>("tags", "title").lean();
    const items = new Map(rows.map(row => [row._id.toString(), row]));
    const echoes = matches.flatMap(({ contentId: id, score }) => {
      const item = items.get(id);
      return item ? [{ item: toCitedItem(item), similarity: score >= CLOSE_SIMILARITY ? "close" as const : "related" as const, reason: echoReason(content, item) }] : [];
    });
    return { status: "ready", echoes: echoes.slice(0, MAX_ECHOES) };
  };
}
export const readEchoes = createEchoService({ index: vectorIndex, space: embeddings, minScore: env.ECHO_MIN_SIMILARITY, mayUseAi: aiEnabledFor });
