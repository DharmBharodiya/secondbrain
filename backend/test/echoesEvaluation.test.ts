import { expect, it } from "vitest";
import { chooseThreshold, halfOf, inHalf, scoreEchoes, subjectOf, thresholds } from "../eval/echoes.js";
import { items } from "../eval/lib.js";

it("splits the items into two fixed halves with ten of every subject", () => {
  for (const half of ["A", "B"] as const) {
    const counts = new Map<string, number>();
    for (const { id } of inHalf(items, half)) counts.set(subjectOf(id), (counts.get(subjectOf(id)) ?? 0) + 1);
    expect(counts.size).toBe(10); expect([...counts.values()].every(count => count === 10)).toBe(true);
  }
  expect([halfOf("recipe-01"), halfOf("recipe-20")]).toEqual(["A", "B"]);
});
it("averages precision over items with an echo, and counts the others in coverage only", () => {
  const lists = new Map([["a-01", ["a-03", "b-01"]], ["a-03", ["a-01"]], ["b-01", []], ["b-03", ["a-01", "a-03", "b-01"]]]);
  const scores = scoreEchoes(lists);
  expect(scores.precision).toBeCloseTo((0.5 + 1 + 1 / 3) / 3); expect(scores.coverage).toBe(0.75); expect(scores.shown).toBe(6);
  expect(scoreEchoes(new Map([["a-01", []]]))).toEqual({ precision: 0, coverage: 0, shown: 0 });
});
it("tries 0.60 to 0.80 in steps of 0.02", () => {
  expect(thresholds).toEqual([0.6, 0.62, 0.64, 0.66, 0.68, 0.7, 0.72, 0.74, 0.76, 0.78, 0.8]);
});
it("chooses the highest coverage with precision of at least 0.9", () => {
  const row = (threshold: number, precision: number, coverage: number) => ({ threshold, precision, coverage, shown: 1 });
  expect(chooseThreshold([row(0.6, 0.89, 1), row(0.62, 0.9, 0.8), row(0.64, 1, 0.7)])?.threshold).toBe(0.62);
  expect(chooseThreshold([row(0.6, 0.92, 0.8), row(0.62, 0.95, 0.8), row(0.64, 0.95, 0.8)])?.threshold).toBe(0.64);
  expect(chooseThreshold([row(0.6, 0.89, 1)])).toBeNull();
});
