import { expect, it } from "vitest";
import { categories, items, itemTexts, queries } from "../eval/lib.js";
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
  expect(ids.size).toBe(200); expect(new Set(itemTexts).size).toBe(200);
  for (const item of items) if (item.intent) expect(intents).toContain(item.intent);
  expect(new Set(queries.map(query => query.id)).size).toBe(60); expect(new Set(queries.map(query => query.query)).size).toBe(60);
  for (const category of categories) expect(queries.filter(query => query.category === category)).toHaveLength(20);
  for (const query of queries) { expect(query.expected.length).toBeGreaterThan(0); for (const id of query.expected) expect(ids).toContain(id); }
});
