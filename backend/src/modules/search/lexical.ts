import type { Types } from "mongoose";
import { ContentModel, TagModel } from "../../db.js";
import { getLogger } from "../../logger.js";

export type OwnedFilter = Record<string, unknown> & { userId: Types.ObjectId };
export async function substringFilter(query: string) {
  const regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  const tags = await TagModel.find({ title: regex }).select("_id").lean();
  return { $or: [{ title: regex }, { notes: regex }, { link: regex }, { sourceUrl: regex }, { "meta.title": regex }, { "meta.description": regex }, { "meta.siteName": regex }, { tags: { $in: tags.map(tag => tag._id) } }] };
}
// Quotes and a leading minus are operators in $text; people typing a search do not expect that.
const plainWords = (query: string) => query.replace(/["\\]/g, " ").replace(/(^|\s)-+/g, "$1");
const isMissingIndex = (error: unknown) => typeof error === "object" && error !== null && "code" in error && error.code === 27;
let warnedMissingIndex = false;
// Once per process: the cause is the same for every search until migration 010 is applied.
function warnMissingIndex() {
  if (warnedMissingIndex) return;
  warnedMissingIndex = true;
  getLogger().warn("The text index on contents is missing, so search matches substrings only. Apply migration 010-hybrid-search.");
}

// Returns content IDs, best match first.
export async function lexicalSearch(filter: OwnedFilter, query: string, limit: number) {
  const ranked = await ContentModel.find({ ...filter, $text: { $search: plainWords(query) } }, { _id: 1, score: { $meta: "textScore" } })
    .sort({ score: { $meta: "textScore" }, createdAt: -1, _id: -1 }).limit(limit).lean()
    // Search keeps working if this version starts before migration 010 has been applied.
    .catch((error: unknown) => { if (!isMissingIndex(error)) throw error; warnMissingIndex(); return []; });
  if (ranked.length) return ranked.map(item => item._id.toString());
  // The text index only knows whole words, so partial words, links and symbols are matched here.
  const rows = await ContentModel.find({ ...filter, ...await substringFilter(query) }).sort({ createdAt: -1, _id: -1 }).limit(limit).select("_id").lean();
  return rows.map(item => item._id.toString());
}
