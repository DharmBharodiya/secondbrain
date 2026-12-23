import { Parser } from "htmlparser2";
import type { ContentMeta } from "../shared/contentSchema.js";
function clean(value: unknown, max: number) { return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : ""; }
function imageUrl(value: unknown, base: string) {
  if (typeof value !== "string" || !value.trim()) return "";
  try { const url = new URL(value, base); return /^https?:$/.test(url.protocol) && !url.username && !url.password && url.href.length <= 2048 ? url.href : ""; } catch { return ""; }
}
function metadata(values: Record<string, unknown>, base: string): ContentMeta {
  const result: ContentMeta = {};
  for (const [key, max] of [["title", 500], ["description", 5000], ["siteName", 200], ["author", 300]] as const) {
    const value = clean(values[key], max); if (value) result[key] = value;
  }
  const thumbnailUrl = imageUrl(values.thumbnailUrl, base);
  if (thumbnailUrl) result.thumbnailUrl = thumbnailUrl;
  if (typeof values.publishedAt === "string") {
    const date = new Date(values.publishedAt); if (Number.isFinite(date.getTime())) result.publishedAt = date.toISOString();
  }
  return result;
}
export function fromOEmbed(text: string, base: string) {
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid provider metadata");
  const item = value as Record<string, unknown>;
  const result = metadata({ title: item.title, description: item.description, siteName: item.provider_name, author: item.author_name, thumbnailUrl: item.thumbnail_url }, base);
  if (!Object.keys(result).length) throw new Error("Empty provider metadata");
  return result;
}
export function fromHtml(text: string, base: string) {
  const values: Record<string, string> = {};
  let inTitle = false, title = "";
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === "title") inTitle = true;
      if (name === "meta") {
        const key = (attrs.property ?? attrs.name)?.toLowerCase();
        if (key && attrs.content && values[key] === undefined) values[key] = attrs.content;
      }
    },
    ontext(value) { if (inTitle && title.length < 500) title += value.slice(0, 500 - title.length); },
    onclosetag(name) { if (name === "title") inTitle = false; },
  }, { decodeEntities: true });
  parser.end(text);
  return metadata({
    title: values["og:title"] || values["twitter:title"] || title,
    description: values["og:description"] || values["twitter:description"] || values.description,
    siteName: values["og:site_name"], author: values.author || values["article:author"],
    thumbnailUrl: values["og:image"] || values["twitter:image"] || values["twitter:image:src"], publishedAt: values["article:published_time"],
  }, base);
}
