// Explains, for the dev set only, why equal-weight fusion ranked an expected item lower than vector search did.
import { equalFusion, fuseRanks } from "../src/modules/search/ranking.js";
import type { EvalQuery } from "./lib.js";

export interface WordMatch { word: string; fields: string[]; items: number }
export interface Blocker { id: string; lexicalRank: number | null; vectorRank: number | null; boosted: boolean; matches: WordMatch[] }
export interface Demotion { query: EvalQuery; expected: string; vectorRank: number; hybridRank: number | null; lexicalRank: number | null; blockers: Blocker[] }
interface Lists { vector: string[]; lexical: string[]; hybrid: string[] }

const rankIn = (list: string[], id: string) => { const index = list.indexOf(id); return index < 0 ? null : index + 1; };

// A blocker is an unexpected item that fusion lifted from below the expected item, or from outside the vector results, to above it.
export function findDemotions(query: EvalQuery, { vector, lexical, hybrid }: Lists, wordMatches: (id: string) => WordMatch[]): Demotion[] {
  const fused = fuseRanks(vector, lexical, equalFusion);
  return query.expected.flatMap(expected => {
    const vectorRank = rankIn(vector, expected), hybridRank = rankIn(hybrid, expected);
    if (vectorRank === null || (hybridRank !== null && hybridRank <= vectorRank)) return [];
    const ahead = new Set(vector.slice(0, vectorRank));
    const blockers = hybrid.slice(0, hybridRank === null ? undefined : hybridRank - 1)
      .filter(id => !ahead.has(id) && !query.expected.includes(id))
      .map(id => ({ id, lexicalRank: rankIn(lexical, id), vectorRank: rankIn(vector, id), boosted: (fused.get(id) ?? 0) <= fused.get(expected)!, matches: wordMatches(id) }));
    return [{ query, expected, vectorRank, hybridRank, lexicalRank: rankIn(lexical, expected), blockers }];
  });
}
export type Cause = "recency boost" | "one word" | "several words" | "part of a word" | "no word match";
export function cause({ lexicalRank, boosted, matches }: Blocker): Cause {
  // Without the boost for newer items it would have stayed below. The fixtures have no stars.
  if (boosted) return "recency boost";
  if (lexicalRank === null) return "no word match";
  return matches.length > 1 ? "several words" : matches.length ? "one word" : "part of a word";
}
