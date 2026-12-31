import type { toContentDTO } from "../../utils/contentDTO.js";
import type { MatchReason } from "../../shared/contentSchema.js";

const stopWords = new Set("a an and are at be by for from how i in is it my of on or that the this to was what with you".split(" "));
// Only explains results, never ranks them, so a rough match for MongoDB's English stemming is enough.
const stem = (word: string) => {
  const root = word.length > 4 ? word.replace(/(ing|ed|es|s|ly)$/, "") : word.replace(/s$/, "");
  return root.replace(/(.)\1$/, "$1").replace(/[ey]$/, "");
};
const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export function wordReasons(item: ReturnType<typeof toContentDTO>, query: string): MatchReason[] {
  const literal = query.toLowerCase();
  const wanted = new Set(words(query).filter(word => !stopWords.has(word)).map(stem));
  const found = (...fields: (string | null | undefined)[]) => fields.some(field => !!field
    && (field.toLowerCase().includes(literal) || words(field).some(word => wanted.has(stem(word)))));
  const fields: [MatchReason, boolean][] = [
    ["title", found(item.title, item.meta.title)], ["tag", found(...item.tags.map(tag => tag.title))],
    ["why", found(item.why)], ["notes", found(item.notes)],
    ["description", found(item.meta.description)], ["site", found(item.meta.siteName)], ["link", found(item.link, item.sourceUrl)],
  ];
  const reasons = fields.flatMap(([reason, matched]) => matched ? [reason] : []);
  return reasons.length ? reasons : ["words"];
}
