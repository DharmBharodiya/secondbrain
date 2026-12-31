import type { Types } from "mongoose";
import * as z from "zod";
import { ContentModel } from "../db.js";
import { enrichmentFields, scheduleEnrichment } from "../enrichment/handler.js";
import { scheduleColors } from "../modules/colors/job.js";
import { scheduleEmbedding } from "../modules/search/embeddings.js";
import { intents, WHY_MAX } from "../shared/intents.js";
import { canonicalizeUrl, detectType } from "../shared/urls.js";
import { contentProjection, toContentDTO, type PopulatedTag } from "./contentDTO.js";
import { useTags } from "./tags.js";

// What can be saved, and how. Shared by POST /content and the MCP tools, so both follow the same rules.
export const intentSchema = z.enum(intents);
export const contentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  type: z.enum(["youtube", "twitter", "instagram", "article", "spotify", "note", "quote", "default", "pinterest", "image"]),
  link: z.preprocess((value) => value === "" ? undefined : value,
    z.url().refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value) && !new URL(value).username && !new URL(value).password, "Link must use HTTP or HTTPS without credentials").optional()),
  notes: z.string().max(5000).optional(),
  tags: z.preprocess((value) => typeof value === "string" ? (value === "" ? [] : value.split(",")) : value,
    z.array(z.string().trim().min(1).max(40)).max(20).optional()),
  sharing: z.enum(["public", "private"]).default("private"),
  intent: z.preprocess(value => value === "" ? null : value, intentSchema.nullable().optional()),
  why: z.preprocess(value => typeof value === "string" ? value.trim() || null : value, z.string().max(WHY_MAX).nullable().optional()),
});
export const captureSchema = contentSchema.extend({
  title: z.string().trim().max(200).optional(), type: contentSchema.shape.type.optional(),
  text: z.string().max(5000).optional(),
  link: contentSchema.shape.link.refine(value => !value || !/\s/.test(value.trim()), "Link must be a single URL without spaces"),
});
export const lookupSchema = captureSchema.shape.link.pipe(z.string("A link is required"));
type Capture = z.infer<typeof captureSchema>;

/** The user's items with the same link, newest first. */
export async function findSavedLinks(userId: Types.ObjectId, url: string) {
  const rows = await ContentModel.find({ userId, canonicalUrl: canonicalizeUrl(url) })
    .sort({ createdAt: -1, _id: -1 }).limit(3).select(contentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean();
  return rows.map(toContentDTO);
}

/** Fills in the type, title and notes that the user did not give. */
export function describeCapture(capture: Capture, hasFile = false) {
  const { link } = capture, text = capture.text ?? capture.notes ?? "";
  if (!link && !hasFile && !capture.title && !text.trim()) throw new z.ZodError([{ code: "custom", path: ["text"], message: "Paste a link, write a note or choose an image." }]);
  const type = capture.type ?? (hasFile ? "image" : link ? detectType(link) : "note");
  const title = capture.title || (!link && !hasFile ? text.trimStart().split(/\r?\n/)[0]!.trim().slice(0, 80) : "");
  return { type, title, notes: capture.text ?? capture.notes };
}

interface Uploaded { secure_url: string; public_id: string; resource_type: string }
export async function saveContent(userId: Types.ObjectId, capture: Capture, { type, title, notes }: ReturnType<typeof describeCapture>, uploaded?: Uploaded) {
  const { link, sharing, intent = null, why = null } = capture;
  const tagsArray = capture.tags ?? [];
  const tagIds = await useTags(tagsArray);
  const content = await ContentModel.create({
    title: title,
    link: link || null,
    type: type,
    notes: notes || null,
    userId,
    tags: tagIds,
    tagNames: tagsArray,
    imageUrl: uploaded?.secure_url || "",
    ...(uploaded ? { imagePublicId: uploaded.public_id, imageResourceType: uploaded.resource_type, paletteStatus: "pending" } : {}),
    sharing: sharing,
    intent, why, triagedAt: intent || why ? new Date() : null,
    ...enrichmentFields(link),
  });
  // Keep optional background scheduling failures outside upload compensation.
  await scheduleEnrichment(content._id.toString());
  if (uploaded) await scheduleColors(content._id.toString());
  // Linked items are embedded once their metadata has arrived.
  if (!link) await scheduleEmbedding(content._id.toString());
  return content._id;
}
