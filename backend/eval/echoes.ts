import type { EvalItem } from "./lib.js";

// Fixture IDs are "<subject>-<number>". Sharing a subject stands in for being related, which is imperfect: see docs/ECHOES_EVAL.md.
export const subjectOf = (id: string) => id.slice(0, id.lastIndexOf("-"));
export type Half = "A" | "B";
// Odd numbers are half A and even numbers half B, so every subject has the same share of both.
export const halfOf = (id: string): Half => Number(id.slice(id.lastIndexOf("-") + 1)) % 2 ? "A" : "B";
export const inHalf = (items: EvalItem[], half: Half) => items.filter(item => halfOf(item.id) === half);

export const thresholds = Array.from({ length: 11 }, (_, step) => (60 + step * 2) / 100);
export const MIN_PRECISION = 0.9;
export type EchoLists = Map<string, string[]>;
export interface EchoScores { precision: number; coverage: number; shown: number }
export interface ThresholdRow extends EchoScores { threshold: number }

const matching = (id: string, echoes: string[]) => echoes.filter(other => subjectOf(other) === subjectOf(id)).length;
/** Precision is averaged over the items that get an echo, so showing nothing is not a mistake; coverage counts it. */
export function scoreEchoes(lists: EchoLists): EchoScores {
  const withEchoes = [...lists].filter(([, echoes]) => echoes.length);
  return {
    precision: withEchoes.length ? withEchoes.reduce((sum, [id, echoes]) => sum + matching(id, echoes) / echoes.length, 0) / withEchoes.length : 0,
    coverage: lists.size ? withEchoes.length / lists.size : 0,
    shown: withEchoes.reduce((sum, [, echoes]) => sum + echoes.length, 0),
  };
}
/** Highest coverage with precision of at least 0.9. Ties go to the higher precision, then the higher threshold. */
export function chooseThreshold(rows: ThresholdRow[]): ThresholdRow | null {
  return rows.filter(row => row.precision >= MIN_PRECISION)
    .sort((a, b) => b.coverage - a.coverage || b.precision - a.precision || b.threshold - a.threshold)[0] ?? null;
}
