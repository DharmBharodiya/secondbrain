import { createHash } from "node:crypto";
import { displayTitle } from "../../shared/urls.js";
import { intentLabels, type Intent } from "../../shared/intents.js";

export const DOCUMENT_TEXT_MAX = 2000;
const DESCRIPTION_MAX = 600;
export interface DocumentSource {
  title?: string | null; link?: string | null; notes?: string | null; intent?: string | null; why?: string | null;
  meta?: { title?: string | null; description?: string | null; siteName?: string | null } | null;
  tagTitles?: string[];
}

// The exact text sent to the embedding provider. Keep docs/PRIVACY.md in step with it.
export function documentText(item: DocumentSource) {
  const title = displayTitle({ title: item.title ?? null, link: item.link ?? null, meta: { title: item.meta?.title ?? null } });
  const fetched = item.meta?.title?.trim();
  const before = [title, item.intent ? intentLabels[item.intent as Intent] : "", item.why];
  const after = [fetched === title ? "" : fetched, item.meta?.description?.trim().slice(0, DESCRIPTION_MAX), item.meta?.siteName, item.tagTitles?.join(", ")];
  const join = (parts: (string | null | undefined)[]) => parts.map(part => part?.trim()).filter(Boolean).join("\n");
  // Long notes give way first, so they never push out the description and tags.
  const room = Math.max(0, DOCUMENT_TEXT_MAX - join([...before, ...after]).length - 1);
  return join([...before, item.notes?.trim().slice(0, room), ...after]).slice(0, DOCUMENT_TEXT_MAX);
}
export function inputHash(text: string, model: string, dims: number) {
  return createHash("sha256").update(JSON.stringify([model, dims, text])).digest("hex");
}
