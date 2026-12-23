import { z } from "zod";
export const metaSchema = z.object({
  title: z.string().max(500).optional(), description: z.string().max(5000).optional(),
  siteName: z.string().max(200).optional(), author: z.string().max(300).optional(),
  thumbnailUrl: z.string().max(2048).optional(), publishedAt: z.iso.datetime().optional(),
}).strict();
export const contentDTOSchema = z.object({
  _id: z.string(), title: z.string(), type: z.enum(["youtube", "twitter", "instagram", "article", "spotify", "note", "quote", "default", "pinterest", "image"]),
  link: z.string(), notes: z.string(), tags: z.array(z.object({ _id: z.string(), title: z.string() }).strict()),
  imageUrl: z.string(), sharing: z.enum(["public", "private"]), createdAt: z.iso.datetime().nullable(), updatedAt: z.iso.datetime().nullable(),
  canonicalUrl: z.string(), provider: z.string(), meta: metaSchema,
  enrichment: z.object({ status: z.enum(["pending", "done", "failed", "skipped"]) }).strict(),
}).strict();
export type ContentMeta = z.infer<typeof metaSchema>;
