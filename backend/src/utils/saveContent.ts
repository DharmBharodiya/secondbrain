import type { Types } from "mongoose";
import * as z from "zod";
import type { UploadApiResponse } from "cloudinary";
import { ContentModel } from "../db.js";
import { enrichmentFields, scheduleEnrichment } from "../enrichment/handler.js";
import { getLogger } from "../logger.js";
import { scheduleColors } from "../modules/colors/job.js";
import type { ImageCheck, ImageFile } from "../modules/images/link.js";
import { scheduleEmbedding } from "../modules/search/embeddings.js";
import { intents, WHY_MAX } from "../shared/intents.js";
import { imageProblems, unwrapImageUrl } from "../shared/imageLinks.js";
import { canonicalizeUrl, detectType } from "../shared/urls.js";
import { deleteAsset } from "./assets.js";
import { contentProjection, toContentDTO, type PopulatedTag } from "./contentDTO.js";
import { useTags } from "./tags.js";
import { UploadFile } from "./UploadFile.js";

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
  // Set by the browser when the uploaded file was pasted as image data.
  sourceKind: z.literal("pasted-image").optional(),
  link: contentSchema.shape.link.refine(value => !value || !/\s/.test(value.trim()), "Link must be a single URL without spaces"),
});
export const lookupSchema = captureSchema.shape.link.pipe(z.string("A link is required"));
type Capture = z.infer<typeof captureSchema>;

/** The user's items with the same link or the same image, newest first. */
export async function findSaved(userId: Types.ObjectId, { url, hash }: { url?: string | undefined; hash?: string | undefined }) {
  // Images are saved under the address inside a Google link, and other items under the link itself.
  const same = [...(url ? [{ canonicalUrl: { $in: [canonicalizeUrl(url), canonicalizeUrl(unwrapImageUrl(url))] } }] : []), ...(hash ? [{ imageHash: hash }] : [])];
  if (!same.length) return [];
  const rows = await ContentModel.find({ userId, $or: same })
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

type Uploaded = Pick<UploadApiResponse, "secure_url" | "public_id" | "resource_type"> & Partial<Pick<UploadApiResponse, "width" | "height">>;
export type StoredImage = Uploaded & Pick<ImageFile, "hash" | "sourceUrl" | "sourceKind">;
export const imageDetails = ({ width, height, hash, sourceUrl, sourceKind }: StoredImage) =>
  ({ imageWidth: width ?? null, imageHeight: height ?? null, imageHash: hash, sourceUrl, sourceKind });
async function saveContent(userId: Types.ObjectId, capture: Capture, { type, title, notes }: ReturnType<typeof describeCapture>, uploaded?: StoredImage) {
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
    ...(uploaded ? { imagePublicId: uploaded.public_id, imageResourceType: uploaded.resource_type, paletteStatus: "pending", ...imageDetails(uploaded) } : {}),
    sharing: sharing,
    intent, why, triagedAt: intent || why ? new Date() : null,
    ...enrichmentFields(link),
    ...(!link && uploaded?.sourceUrl ? { canonicalUrl: canonicalizeUrl(uploaded.sourceUrl) } : {}),
  });
  // Keep optional background scheduling failures outside upload compensation.
  await scheduleEnrichment(content._id.toString());
  if (uploaded) await scheduleColors(content._id.toString());
  // Linked items are embedded once their metadata has arrived.
  if (!link) await scheduleEmbedding(content._id.toString());
  return content._id;
}

/**
 * Saves a capture whose link or file has already been checked. An image is copied to our storage first. If a linked image cannot be
 * copied, the link is saved instead, and the reason is returned to be shown to the user.
 */
export async function saveCapture(userId: Types.ObjectId, capture: Capture, { image, problem }: ImageCheck, requestId?: string) {
  const linked = !!image?.sourceUrl;
  let uploaded: StoredImage | undefined;
  // Checks the capture before anything is uploaded.
  let described = describeCapture(image ? { ...capture, type: "image" } : linkCapture(capture), !!image);
  if (image) {
    try { uploaded = { ...await UploadFile(image.bytes), hash: image.hash, sourceUrl: image.sourceUrl, sourceKind: image.sourceKind }; }
    catch (error) {
      if (!linked) throw error;
      // The provider's error may contain credentials or signed addresses.
      getLogger().error({ event: "image_copy_failed", requestId }, "Unable to store a linked image; it was saved as a link");
      problem = "not_stored";
      described = describeCapture(linkCapture(capture));
    }
  }
  try {
    // A copied image keeps its address as its source. It is not a page to fetch details from.
    const contentId = await saveContent(userId, uploaded && linked ? { ...capture, link: undefined } : capture, described, uploaded);
    return { contentId, reason: problem && imageProblems[problem] };
  } catch (error) {
    if (uploaded?.public_id) await deleteAsset(uploaded.public_id, uploaded.resource_type, requestId);
    throw error;
  }
}
// A link that turned out not to be an image is described like any other link.
const linkCapture = (capture: Capture): Capture => capture.link && capture.type === "image" ? { ...capture, type: undefined } : capture;
