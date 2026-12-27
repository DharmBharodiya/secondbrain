import { expect, it } from "vitest";
import { categories, hashText, holdoutQueries, items, itemTexts, mergeVectors, missingTexts, queries, queryTexts } from "../eval/lib.js";
import { average, recallAt, reciprocalRank, regressions } from "../eval/metrics.js";
import { intents } from "../src/shared/intents.js";

it("computes recall, reciprocal rank and averages", () => {
  const ranked = ["a", "b", "c", "d", "e", "f"];
  expect(recallAt(ranked, ["b", "f"], 5)).toBe(0.5); expect(recallAt(ranked, ["b", "f"], 10)).toBe(1); expect(recallAt([], ["a"], 5)).toBe(0);
  expect(reciprocalRank(ranked, ["f", "c"])).toBeCloseTo(1 / 3); expect(reciprocalRank(ranked, ["z"])).toBe(0);
  expect(average([{ recall5: 1, recall10: 1, mrr: 1 }, { recall5: 0, recall10: 1, mrr: 0.5 }])).toEqual({ recall5: 0.5, recall10: 1, mrr: 0.75 });
});
it("allows small drops only", () => {
  const baseline = { recall5: 0.8, recall10: 0.9, mrr: 0.7 };
  expect(regressions({ recall5: 0.79, recall10: 0.95, mrr: 0.69 }, baseline, 0.02)).toEqual([]);
  expect(regressions({ recall5: 0.77, recall10: 0.9, mrr: 0.6 }, baseline, 0.02)).toEqual(["recall5", "mrr"]);
});
it("has consistent fixtures", () => {
  const ids = new Set(items.map(item => item.id));
  expect(ids.size).toBe(200); expect(new Set(itemTexts.map(item => item.text)).size).toBe(200);
  for (const item of items) if (item.intent) expect(intents).toContain(item.intent);
  const all = [...queries, ...holdoutQueries];
  expect(new Set(all.map(query => query.id)).size).toBe(90); expect(new Set(all.map(query => query.query)).size).toBe(90);
  for (const category of categories) {
    expect(queries.filter(query => query.category === category)).toHaveLength(20);
    expect(holdoutQueries.filter(query => query.category === category)).toHaveLength(10);
  }
  for (const query of all) { expect(query.expected.length).toBeGreaterThan(0); for (const id of query.expected) expect(ids).toContain(id); }
});
it("embeds only new or changed texts and keeps the other vectors", () => {
  const all = [...itemTexts, ...queryTexts];
  expect(missingTexts(all, null)).toHaveLength(290);
  const full = mergeVectors(null, new Map(all.map(({ id }) => [id, new Float32Array([1, 0])])));
  expect(missingTexts(all, full)).toEqual([]);
  const { h01: _absent, ...textHashes } = full.textHashes;
  const old = { ...full, textHashes: { ...textHashes, q01: hashText("old text"), gone: "x" }, queries: { ...full.queries, gone: "x" } };
  expect(missingTexts(all, old).map(({ id }) => id)).toEqual(["q01", "h01"]);
  const merged = mergeVectors(old, new Map(["q01", "h01"].map(id => [id, new Float32Array([0, 1])])));
  expect(missingTexts(all, merged)).toEqual([]);
  expect(merged.queries.gone).toBeUndefined(); expect(merged.textHashes.gone).toBeUndefined();
  expect(merged.queries.q02).toBe(full.queries.q02); expect(merged.queries.h01).not.toBe(full.queries.h01);
});
