import { expect, it } from "vitest";
import { boost, cosineSimilarity, equalFusion, fuseRanks } from "../src/modules/search/ranking.js";
import { LruCache } from "../src/modules/search/lruCache.js";
import { decodeVector, encodeVector } from "../src/modules/search/vectors.js";

it("computes cosine similarity", () => {
  expect(cosineSimilarity([1, 0], [1, 0])).toBe(1); expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  expect(cosineSimilarity([1, 2], [-1, -2])).toBeCloseTo(-1); expect(cosineSimilarity([1, 2, 3], [4, 5, 6])).toBeCloseTo(0.974632, 6);
  expect(cosineSimilarity([1, 1], [10, 10])).toBeCloseTo(1); expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  expect(() => cosineSimilarity([1], [1, 2])).toThrow("same length");
});
it("fuses equal weights with k = 60, so agreement beats a single first place", () => {
  const scores = fuseRanks(["a", "b"], ["c", "b"], equalFusion);
  expect(scores.get("a")).toBeCloseTo(1 / 61, 12); expect(scores.get("b")).toBeCloseTo(2 / 62, 12);
  expect([...scores].sort((x, y) => y[1] - x[1])[0]![0]).toBe("b");
  expect(fuseRanks([], [], equalFusion).size).toBe(0);
});
it("weighs words, counts only the first few, and lists the rest last in their own order", () => {
  const order = (fusion: { lexicalWeight: number; lexicalTop: number }) =>
    [...fuseRanks(["v1", "v2", "both"], ["w1", "both", "w3", "w4"], fusion)].sort((x, y) => y[1] - x[1]).map(([id]) => id);
  const scores = fuseRanks(["v1", "both"], ["w1", "both", "w3"], { lexicalWeight: 0.5, lexicalTop: 2 });
  expect(scores.get("both")).toBeCloseTo(1 / 62 + 0.5 / 62, 12); expect(scores.get("w1")).toBeCloseTo(0.5 / 61, 12);
  expect(scores.get("w3")).toBeGreaterThan(0); expect(scores.get("w3")).toBeLessThan(1e-7);
  expect(order({ lexicalWeight: 0.5, lexicalTop: 2 })).toEqual(["both", "v1", "v2", "w1", "w3", "w4"]);
  expect(order({ lexicalWeight: 0, lexicalTop: 50 })).toEqual(["v1", "v2", "both", "w1", "w3", "w4"]);
});
it("keeps boosts too small to outweigh a match in both lists of equal weight", () => {
  const now = Date.now();
  const best = boost(1 / 61, { starred: true, createdAt: new Date(now), now });
  expect(best).toBeCloseTo(1.1 / 61, 12); expect(best).toBeLessThan(2 / 110);
  expect(boost(1, { starred: false, createdAt: undefined, now })).toBe(1);
  expect(boost(1, { starred: false, createdAt: new Date(now - 30 * 86400000), now })).toBeCloseTo(1 + 0.05 / Math.E);
});
it("stores vectors as little-endian float32", () => {
  const vector = new Float32Array([0.5, -1, 0.1]);
  expect(encodeVector(vector).subarray(0, 4).toString("hex")).toBe("0000003f");
  expect(decodeVector(encodeVector(vector))).toEqual(vector);
});
it("evicts the least recently used entry by weight, and expired entries", () => {
  let now = 0;
  const cache = new LruCache<number>({ maxWeight: 10, ttlMs: 100, weigh: value => value, now: () => now });
  cache.set("a", 4); cache.set("b", 4); cache.get("a"); cache.set("c", 4);
  expect([cache.get("a"), cache.get("b"), cache.get("c")]).toEqual([4, undefined, 4]);
  cache.set("huge", 11); expect(cache.get("huge")).toBeUndefined(); expect(cache.get("a")).toBe(4);
  now = 100; expect(cache.get("a")).toBeUndefined();
});
