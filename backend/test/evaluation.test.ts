import { expect, it } from "vitest";
import { categories, hashText, holdoutQueries, items, itemTexts, mergeVectors, missingTexts, queries, queryTexts } from "../eval/lib.js";
import { cause, findDemotions } from "../eval/diagnostics.js";
import { chooseSetting } from "../eval/grid.js";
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
it("explains which unexpected items fusion placed above an expected one", () => {
  const query = { id: "q", category: "vague" as const, query: "warm home", expected: ["a", "b"] };
  const matches = { x: [{ word: "home", fields: ["title"], items: 3 }], y: [{ word: "home", fields: ["tag"], items: 3 }, { word: "warm", fields: ["notes"], items: 2 }] } as Record<string, { word: string; fields: string[]; items: number }[]>;
  const [demotion, ...others] = findDemotions(query, { vector: ["c", "a", "x", "b"], lexical: ["y", "x", "z"], hybrid: ["x", "b", "y", "c", "w", "a"] }, id => matches[id] ?? []);
  // "b" rose, "c" was already ahead and "b" is expected too, so none of them count against fusion.
  expect(others).toEqual([]);
  expect(demotion).toMatchObject({ expected: "a", vectorRank: 2, hybridRank: 6, lexicalRank: null });
  expect(demotion!.blockers.map(blocker => [blocker.id, blocker.lexicalRank, blocker.vectorRank, cause(blocker)]))
    .toEqual([["x", 2, 3, "one word"], ["y", 1, null, "several words"], ["w", null, null, "recency boost"]]);
  expect(cause({ id: "z", lexicalRank: 3, vectorRank: 9, boosted: false, matches: [] })).toBe("part of a word");
});
it("chooses the best dev MRR that keeps exact queries at their previous level", () => {
  const row = (lexicalWeight: number, lexicalTop: number, mrr: number, exactMrr: number, recall5 = 0.9) =>
    ({ lexicalWeight, lexicalTop, overall: { recall5, recall10: 1, mrr }, exact: { recall5: 1, recall10: 1, mrr: exactMrr } });
  const pick = (...rows: ReturnType<typeof row>[]) => { const { lexicalWeight, lexicalTop } = chooseSetting([...rows, row(1, 50, 0.8, 0.95)]); return [lexicalWeight, lexicalTop]; };
  expect(pick(row(0, 5, 0.99, 0.94), row(0.5, 5, 0.9, 0.95))).toEqual([0.5, 5]);
  expect(pick(row(0, 5, 0.9, 1), row(0.25, 5, 0.9, 1, 0.95), row(0.5, 5, 0.9, 1))).toEqual([0.25, 5]);
  expect(pick(row(0, 5, 0.9, 1), row(0.25, 10, 0.9, 1), row(0.25, 5, 0.9, 1))).toEqual([0.25, 5]);
  expect(pick(row(0.5, 5, 0.7, 1))).toEqual([1, 50]);
});
