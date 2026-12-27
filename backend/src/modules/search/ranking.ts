export function cosineSimilarity(a: ArrayLike<number>, b: ArrayLike<number>) {
  if (a.length !== b.length) throw new Error("Vectors must have the same length");
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i]! * b[i]!; normA += a[i]! ** 2; normB += b[i]! ** 2; }
  return normA && normB ? dot / Math.sqrt(normA * normB) : 0;
}
export const RRF_K = 60;
// Reciprocal Rank Fusion: each list adds 1 / (k + rank), with ranks starting at 1.
export function fuseRanks(lists: string[][], k = RRF_K) {
  const scores = new Map<string, number>();
  for (const list of lists) list.forEach((id, index) => scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1)));
  return scores;
}
// Small enough to reorder close neighbours only: neither can outweigh a match in both lists.
const starBoost = 0.05, recencyBoost = 0.05, recencyDays = 30;
export function boost(score: number, { starred, createdAt, now }: { starred: boolean; createdAt: Date | undefined; now: number }) {
  const days = createdAt ? Math.max(0, now - createdAt.getTime()) / 86400000 : Infinity;
  return score * (1 + (starred ? starBoost : 0) + recencyBoost * Math.exp(-days / recencyDays));
}
