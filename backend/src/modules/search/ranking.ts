export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length) throw new Error("Vectors must have the same length");
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i]! * b[i]!; normA += a[i]! ** 2; normB += b[i]! ** 2; }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}
export const RRF_K = 60;
export interface Fusion { lexicalWeight: number; lexicalTop: number }
export const equalFusion: Fusion = { lexicalWeight: 1, lexicalTop: Infinity };
// Word matches that earn no weight are still returned, in their own order after everything else.
const tailWeight = 1e-6;
// Weighted Reciprocal Rank Fusion: a list adds weight / (k + rank), with ranks starting at 1. The vector
// weight is 1, since only the ratio matters. Only the first lexicalTop word matches earn their weight.
export function fuseRanks(vector: string[], lexical: string[], { lexicalWeight, lexicalTop }: Fusion, k = RRF_K) {
  const scores = new Map<string, number>();
  const add = (id: string, index: number, weight: number) => scores.set(id, (scores.get(id) ?? 0) + weight / (k + index + 1));
  vector.forEach((id, index) => add(id, index, 1));
  lexical.forEach((id, index) => add(id, index, index < lexicalTop ? Math.max(lexicalWeight, tailWeight) : tailWeight));
  return scores;
}
// At most 10% together. Near the top that is worth a few places, since neighbouring ranks differ by under 2%.
const starBoost = 0.05, recencyBoost = 0.05, recencyDays = 30;
export function boost(score: number, { starred, createdAt, now }: { starred: boolean; createdAt: Date | undefined; now: number }) {
  const days = createdAt ? Math.max(0, now - createdAt.getTime()) / 86400000 : Infinity;
  return score * (1 + (starred ? starBoost : 0) + recencyBoost * Math.exp(-days / recencyDays));
}
