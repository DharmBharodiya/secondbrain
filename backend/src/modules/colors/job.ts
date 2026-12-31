import mongoose from "mongoose";
import { ContentModel } from "../../db.js";
import { FetchError, safeFetchImage } from "../../integrations/fetcher.js";
import { enqueueLatest, type Payload } from "../../jobs/queue.js";
import { RetryLaterError } from "../../jobs/retryLater.js";
import { getLogger } from "../../logger.js";
import { smallImageUrl } from "../../shared/images.js";
import { bucketsOf } from "./buckets.js";

interface ImageFields { imageUrl?: string | null; meta?: { thumbnailUrl?: string | null } | null }
/** The image the app shows for the item: the owner's upload, or the thumbnail enrichment found. No other address is ever fetched. */
function imageOf(item: ImageFields) {
  // The app's lists use this same small copy of an upload, so Cloudinary has usually made it already. It also keeps large uploads under the size limit.
  if (item.imageUrl) return { url: smallImageUrl(item.imageUrl), source: "upload" as const };
  return item.meta?.thumbnailUrl ? { url: item.meta.thumbnailUrl, source: "thumbnail" as const } : null;
}

export const noPalette = { palette: [], colorBuckets: [], paletteStatus: "none", paletteSource: null };
/** The fields to change along with a thumbnail. The colors have to be extracted if they make the item "pending". */
export function paletteAfterEnrichment(item: ImageFields & { paletteStatus?: string | null }, thumbnailUrl: string | undefined) {
  if (item.imageUrl) return {};
  if (!thumbnailUrl) return noPalette;
  if (thumbnailUrl !== item.meta?.thumbnailUrl) return { ...noPalette, paletteStatus: "pending" };
  return item.paletteStatus === "done" ? {} : { paletteStatus: "pending" };
}

// Best effort: colors are an extra, so a scheduling problem never fails the caller.
export async function scheduleColors(contentId: string) {
  try { await enqueueLatest("extract-colors", { contentId }, `colors:${contentId}`); }
  catch {
    getLogger().error("Unable to schedule color extraction.");
    await ContentModel.updateOne({ _id: contentId, paletteStatus: "pending" }, { $set: { paletteStatus: "failed" } }, { timestamps: false }).catch(() => {});
  }
}

// Trying again cannot help with these.
const permanent = new Set(["blocked_url", "redirect_limit", "content_type", "too_large"]);
export async function extractColors(payload: Payload) {
  if (typeof payload.contentId !== "string" || !mongoose.isObjectIdOrHexString(payload.contentId)) throw new Error("Invalid color job");
  const content = await ContentModel.findById(payload.contentId).select("imageUrl meta.thumbnailUrl").lean();
  if (!content) return;
  // Has no effect if the image changed in the meantime: whatever changed it scheduled another job. Not an edit, so updatedAt stays.
  const save = (fields: Record<string, unknown>) => ContentModel.updateOne(
    { _id: content._id, imageUrl: content.imageUrl ?? null, "meta.thumbnailUrl": content.meta?.thumbnailUrl ?? null }, { $set: fields }, { timestamps: false });
  const image = imageOf(content);
  if (!image) { await save(noPalette); return; }
  // Loaded here so that the API still starts and serves everything else if sharp's native library is missing.
  const { extractPalette, UnusableImageError } = await import("./palette.js");
  try {
    const { body } = await safeFetchImage(image.url);
    const palette = await extractPalette(body);
    await save({ palette, colorBuckets: bucketsOf(palette), paletteStatus: "done", paletteSource: image.source });
  } catch (error) {
    // No request was made, so the status is unchanged while the job waits.
    if (error instanceof RetryLaterError && !error.countAttempt) throw error;
    await save({ paletteStatus: "failed" });
    if (error instanceof UnusableImageError || (error instanceof FetchError && permanent.has(error.code))) return;
    throw error instanceof RetryLaterError ? error : new Error("Color extraction failed.");
  }
}
