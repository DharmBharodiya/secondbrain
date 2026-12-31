import { z } from "zod";
import { intents, WHY_MAX } from "./intents.js";
export const metaSchema = z.object({
  title: z.string().max(500).optional(), description: z.string().max(5000).optional(),
  siteName: z.string().max(200).optional(), author: z.string().max(300).optional(),
  thumbnailUrl: z.string().max(2048).optional(), publishedAt: z.iso.datetime().optional(),
}).strict();
// Anyone with a board link can read this shape: never add private owner fields to it.
export const publicContentDTOSchema = z.object({
  _id: z.string(), title: z.string(), type: z.enum(["youtube", "twitter", "instagram", "article", "spotify", "note", "quote", "default", "pinterest", "image"]),
  link: z.string(), notes: z.string(), tags: z.array(z.object({ _id: z.string(), title: z.string() }).strict()),
  imageUrl: z.string(), sharing: z.enum(["public", "private"]), createdAt: z.iso.datetime().nullable(), updatedAt: z.iso.datetime().nullable(),
  canonicalUrl: z.string(), provider: z.string(), meta: metaSchema,
  enrichment: z.object({ status: z.enum(["pending", "done", "failed", "skipped"]) }).strict(),
}).strict();
export const contentDTOSchema = publicContentDTOSchema.extend({
  intent: z.enum(intents).nullable(), why: z.string().max(WHY_MAX).nullable(),
  lastOpenedAt: z.iso.datetime().nullable(), openCount: z.number().int().min(0), inInbox: z.boolean(),
  archivedAt: z.iso.datetime().nullable(),
  // Where a copied image came from, and its size in pixels.
  sourceUrl: z.string().nullable(), sourceKind: z.enum(["pasted-image"]).nullable(),
  imageWidth: z.number().nullable(), imageHeight: z.number().nullable(),
  // The main colors of the image, largest first, with the share of the image each has.
  palette: z.array(z.object({ hex: z.string().regex(/^#[\da-f]{6}$/), weight: z.number().min(0).max(1) }).strict()).max(5),
}).strict();
// "words" is the fallback when a text match cannot be traced to one field.
export const matchReasons = ["title", "tag", "why", "notes", "description", "site", "link", "words", "meaning"] as const;
export type MatchReason = typeof matchReasons[number];
export const searchResultSchema = contentDTOSchema.extend({ matchReasons: z.array(z.enum(matchReasons)) }).strict();
export type SearchResult = z.infer<typeof searchResultSchema>;
export type ContentMeta = z.infer<typeof metaSchema>;
