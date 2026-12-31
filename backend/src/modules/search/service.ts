import mongoose from "mongoose";
import { embeddings } from "../../config/embeddings.js";
import { env } from "../../config/env.js";
import { ContentModel, StarModel } from "../../db.js";
import { EmbeddingError } from "../../integrations/llm.js";
import { getLogger } from "../../logger.js";
import { contentProjection, toContentDTO, type PopulatedTag } from "../../utils/contentDTO.js";
import type { SearchResult } from "../../shared/contentSchema.js";
import { rankByColor } from "../colors/query.js";
import { aiEnabledFor } from "./aiSetting.js";
import { lexicalSearch, type OwnedFilter } from "./lexical.js";
import { LruCache } from "./lruCache.js";
import { wordReasons } from "./matchReasons.js";
import { boost, equalFusion, fuseRanks, type Fusion } from "./ranking.js";
import { vectorIndex, type VectorIndex, type VectorMatch } from "./vectorIndex.js";

export const SEARCH_LIMIT = 50;
// Shorter queries are mostly words still being typed, and say too little to match by meaning.
export const MIN_SEMANTIC_QUERY = 3;
export interface SearchFilters { type?: string | undefined; intent?: string | undefined; starred?: boolean; color?: string | undefined }
export type EmbedQuery = (query: string) => Promise<Float32Array>;
interface Dependencies { index: VectorIndex; embedQuery: EmbedQuery; minScore: number; fusion: Fusion; now?: () => number; mayUseAi?: (userId: mongoose.Types.ObjectId) => Promise<boolean> }

export function cachedQueryEmbedder(embed: EmbedQuery, options: { now?: () => number } = {}): EmbedQuery {
  const cache = new LruCache<Float32Array>({ maxWeight: 500, ttlMs: 10 * 60000, ...options });
  return async query => {
    const key = query.toLowerCase().replace(/\s+/g, " ");
    const cached = cache.get(key);
    if (cached) return cached;
    const vector = await embed(key);
    cache.set(key, vector);
    return vector;
  };
}

export function createSearchService({ index, embedQuery, minScore, fusion, now = Date.now, mayUseAi = async () => true }: Dependencies) {
  // Null means the vector stage could not run, so the answer rests on words alone.
  async function semanticSearch(filter: OwnedFilter, filtered: boolean, query: string): Promise<VectorMatch[] | null> {
    if ([...query.trim()].length < MIN_SEMANTIC_QUERY) return null;
    try {
      if (!await mayUseAi(filter.userId)) return null;
      if (!await index.hasVectors(filter.userId)) return null;
      const [vector, allowed] = await Promise.all([
        embedQuery(query),
        // Filter before ranking, or matches outside the filter would use up the top places.
        filtered ? ContentModel.find(filter).select("_id").lean() : undefined,
      ]);
      return await index.search(filter.userId, vector, {
        limit: SEARCH_LIMIT, minScore, ...(allowed ? { only: new Set(allowed.map(item => item._id.toString())) } : {}),
      });
    } catch (error) {
      if (!(error instanceof EmbeddingError)) getLogger().error("Vector search failed; using word matches only.");
      // A missing key is reported once at startup, and an open circuit by the failures that opened it.
      else if (error.reason !== "circuit_open" && error.reason !== "missing_key") getLogger().warn({ reason: error.reason }, "Query embedding unavailable; using word matches only.");
      return null;
    }
  }

  return async function search(userId: mongoose.Types.ObjectId, query: string, { type, intent, starred, color }: SearchFilters = {}, limit = SEARCH_LIMIT) {
    const filter: OwnedFilter = { userId, ...(type ? { type } : {}), ...(intent ? { intent } : {}) };
    if (starred) filter._id = { $in: (await StarModel.find({ userId }).select("contentId").lean()).map(star => star.contentId) };
    // The words decide the order here, so the color only says which items may match.
    if (color) filter._id = { $in: (await rankByColor(filter, color)).map(item => item._id) };
    const [lexical, semantic] = await Promise.all([
      lexicalSearch(filter, query, SEARCH_LIMIT), semanticSearch(filter, !!(type || intent || starred || color), query),
    ]);
    // Without a vector stage there is nothing to weigh words against, so all of them count in full.
    const scores = fuseRanks(semantic?.map(match => match.contentId) ?? [], lexical, semantic ? fusion : equalFusion);
    const ids = [...scores.keys()].map(id => new mongoose.Types.ObjectId(id));
    const [rows, stars] = await Promise.all([
      // The owner filter applies again here, whatever the two stages returned.
      ContentModel.find({ $and: [filter, { _id: { $in: ids } }] }).select(contentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean(),
      StarModel.find({ userId, contentId: { $in: ids } }).select("contentId").lean(),
    ]);
    const starredIds = new Set(stars.map(star => star.contentId!.toString()));
    const byWords = new Set(lexical), byMeaning = new Set(semantic?.map(match => match.contentId));
    const ranked = rows.map(row => {
      const id = row._id.toString();
      return { id, row, score: boost(scores.get(id)!, { starred: starredIds.has(id), createdAt: row.createdAt, now: now() }) };
    }).sort((a, b) => b.score - a.score || b.id.localeCompare(a.id)).slice(0, Math.min(limit, SEARCH_LIMIT));
    const results = ranked.map(({ id, row }): SearchResult => {
      const item = toContentDTO(row);
      return { ...item, matchReasons: [...(byWords.has(id) ? wordReasons(item, query) : []), ...(byMeaning.has(id) ? ["meaning" as const] : [])] } as SearchResult;
    });
    return { results, starredIds: ranked.flatMap(({ id }) => starredIds.has(id) ? [id] : []), mode: semantic ? "hybrid" as const : "lexical" as const };
  };
}

export const searchContent = createSearchService({
  index: vectorIndex, mayUseAi: aiEnabledFor, minScore: env.SEARCH_MIN_SIMILARITY,
  fusion: { lexicalWeight: env.SEARCH_LEXICAL_WEIGHT, lexicalTop: env.SEARCH_LEXICAL_TOP },
  embedQuery: cachedQueryEmbedder(async query => (await embeddings.embed([query], { taskType: "query" }))[0]!),
});
