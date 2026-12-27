export interface Scores { recall5: number; recall10: number; mrr: number }
export const metricNames = ["recall5", "recall10", "mrr"] as const;

export function recallAt(ranked: string[], expected: string[], k: number) {
  const top = new Set(ranked.slice(0, k));
  return expected.filter(id => top.has(id)).length / expected.length;
}
export function reciprocalRank(ranked: string[], expected: string[]) {
  const index = ranked.findIndex(id => expected.includes(id));
  return index < 0 ? 0 : 1 / (index + 1);
}
export function score(ranked: string[], expected: string[]): Scores {
  return { recall5: recallAt(ranked, expected, 5), recall10: recallAt(ranked, expected, 10), mrr: reciprocalRank(ranked, expected) };
}
export function average(scores: Scores[]): Scores {
  const mean = (name: keyof Scores) => scores.reduce((sum, item) => sum + item[name], 0) / scores.length;
  return { recall5: mean("recall5"), recall10: mean("recall10"), mrr: mean("mrr") };
}
export function regressions(current: Scores, baseline: Scores, margin: number) {
  return metricNames.filter(name => current[name] < baseline[name] - margin);
}
