import type { Db } from "./runner.js";

// Items whose copied tag titles are missing, or differ because a version that does not know the field
// changed their tags. Order does not matter: the copy only feeds the text index.
const outdatedTagNames = [
  { $match: { $or: [{ "tags.0": { $exists: true } }, { "tagNames.0": { $exists: true } }] } },
  { $lookup: { from: "tags", localField: "tags", foreignField: "_id", as: "found" } },
  { $match: { $expr: { $or: [{ $eq: [{ $type: "$tagNames" }, "missing"] }, { $not: [{ $setEquals: ["$found.title", { $ifNull: ["$tagNames", []] }] }] }] } } },
  { $project: { tagNames: "$found.title" } },
];
export async function countOutdatedTagNames(db: Db) {
  const [result] = await db.collection("contents").aggregate<{ count: number }>([...outdatedTagNames, { $count: "count" }]).toArray();
  return result?.count ?? 0;
}
export async function refreshTagNames(db: Db) {
  await db.collection("contents").aggregate([
    ...outdatedTagNames, { $merge: { into: "contents", on: "_id", whenMatched: "merge", whenNotMatched: "discard" } },
  ]).toArray();
}
