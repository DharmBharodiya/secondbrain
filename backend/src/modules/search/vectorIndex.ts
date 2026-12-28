import type { mongo, Types } from "mongoose";
import { embeddings } from "../../config/embeddings.js";
import { EmbeddingModel } from "../../db.js";
import { LruCache } from "./lruCache.js";
import { cosineSimilarity } from "./ranking.js";
import { decodeVector } from "./vectors.js";

export interface VectorMatch { contentId: string; score: number }
export interface VectorSearchOptions { limit: number; minScore: number; only?: ReadonlySet<string>; exclude?: ReadonlySet<string> }
// Every call names one owner. An implementation must never read another owner's vectors.
export interface VectorIndex {
  hasVectors(userId: Types.ObjectId): Promise<boolean>;
  search(userId: Types.ObjectId, query: Float32Array, options: VectorSearchOptions): Promise<VectorMatch[]>;
  invalidate(userId: Types.ObjectId): void;
}

type Entry = { contentId: string; vector: Float32Array };
const cacheBytes = 64 * 1024 * 1024;
// Invalidation only reaches this process, so another instance's writes appear within this time.
const cacheMs = 5 * 60000;

export class BruteForceVectorIndex implements VectorIndex {
  private cache: LruCache<Entry[]>;
  private writes = 0;
  constructor(private space: { model: string; dims: number }, options: { maxBytes?: number; now?: () => number } = {}) {
    this.cache = new LruCache({
      maxWeight: options.maxBytes ?? cacheBytes, ttlMs: cacheMs, ...(options.now ? { now: options.now } : {}),
      weigh: entries => 1 + entries.length * space.dims * 4,
    });
  }
  private async load(userId: Types.ObjectId) {
    const key = userId.toString();
    const cached = this.cache.get(key);
    if (cached) return cached;
    const writes = this.writes;
    const { model, dims } = this.space;
    // Vectors from another model are not comparable, so they are ignored until re-embedded.
    const rows = await EmbeddingModel.find({ userId, model, dims }).select("contentId vector -_id").lean();
    const entries = rows.map(row => ({ contentId: row.contentId.toString(), vector: decodeVector((row.vector as unknown as mongo.Binary).buffer) }))
      .filter(entry => entry.vector.length === dims);
    // A write during the read may be missing from these rows, so do not keep them.
    if (writes === this.writes) this.cache.set(key, entries);
    return entries;
  }
  async hasVectors(userId: Types.ObjectId) { return (await this.load(userId)).length > 0; }
  async search(userId: Types.ObjectId, query: Float32Array, { limit, minScore, only, exclude }: VectorSearchOptions) {
    return (await this.load(userId))
      .filter(entry => (!only || only.has(entry.contentId)) && !exclude?.has(entry.contentId))
      .map(entry => ({ contentId: entry.contentId, score: cosineSimilarity(query, entry.vector) }))
      .filter(match => match.score >= minScore)
      .sort((a, b) => b.score - a.score || a.contentId.localeCompare(b.contentId))
      .slice(0, limit);
  }
  invalidate(userId: Types.ObjectId) { this.writes++; this.cache.delete(userId.toString()); }
}
export const vectorIndex: VectorIndex = new BruteForceVectorIndex(embeddings);
