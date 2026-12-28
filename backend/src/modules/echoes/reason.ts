import { intentLabels, type Intent } from "../../shared/intents.js";

export interface ReasonFields { tags: { title: string }[]; link?: string | null | undefined; intent?: string | null | undefined }
const site = (link: string | null | undefined) => {
  try { return new URL(link ?? "").hostname.replace(/^www\./, ""); } catch { return ""; }
};

// Built only from what the two items have in common, most specific first.
export function echoReason(item: ReasonFields, other: ReasonFields) {
  const wanted = new Set(item.tags.map(tag => tag.title.toLowerCase()));
  const shared = other.tags.map(tag => tag.title).filter(title => wanted.has(title.toLowerCase()));
  if (shared.length) return `Both tagged ${shared.slice(0, 2).join(", ")}`;
  const host = site(item.link);
  if (host && host === site(other.link)) return `Both from ${host}`;
  if (item.intent && item.intent === other.intent) return `Both saved as "${intentLabels[item.intent as Intent]}"`;
  return "Similar topic";
}
