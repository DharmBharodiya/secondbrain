import mongoose from "mongoose";
import { ContentModel, UserModel } from "../../db.js";
import { FetchError } from "../../integrations/fetcher.js";
import type { Payload } from "../../jobs/queue.js";
import { RetryLaterError } from "../../jobs/retryLater.js";
import { canonicalizeUrl } from "../../shared/urls.js";
import { deleteAsset } from "../../utils/assets.js";
import { imageDetails } from "../../utils/saveContent.js";
import { UploadFile } from "../../utils/UploadFile.js";
import { noPalette, scheduleColors } from "../colors/job.js";
import { scheduleEmbedding } from "../search/embeddings.js";
import { downloadImage, type ImageFile } from "./link.js";

// The site may answer differently later. Every other problem is about the file or the address itself.
const temporary = new Set(["http_error", "timeout", "fetch_failed"]);

/** Turns a saved link into an image, if the same checks as for a new link confirm that it is one. Queued by migration 019. */
export async function convertImageLink(payload: Payload) {
  if (typeof payload.contentId !== "string" || !mongoose.isObjectIdOrHexString(payload.contentId)) throw new Error("Invalid image job");
  const content = await ContentModel.findById(payload.contentId).select("link type imageUrl userId").lean();
  if (!content?.link || content.imageUrl) return;
  // Nothing new is stored for an account that is being deleted.
  if (!await UserModel.exists({ _id: content.userId, deletedAt: null })) return;
  let image: ImageFile;
  try { image = await downloadImage(content.link, false); }
  catch (error) {
    if (error instanceof RetryLaterError) throw error;
    if (error instanceof FetchError && !temporary.has(error.code)) return;
    throw new Error("Image check failed.");
  }
  const uploaded = await UploadFile(image.bytes);
  const discard = () => deleteAsset(uploaded.public_id, uploaded.resource_type);
  let converted: boolean;
  try {
    // Has no effect if the item was edited or deleted in the meantime. Not an edit, so updatedAt stays.
    const result = await ContentModel.updateOne({ _id: content._id, link: content.link, type: content.type ?? null, imageUrl: { $in: [null, ""] } }, { $set: {
      ...noPalette, paletteStatus: "pending", type: "image", link: null, canonicalUrl: canonicalizeUrl(image.sourceUrl!), provider: "", meta: {}, enrichment: { status: "skipped" },
      imageUrl: uploaded.secure_url, imagePublicId: uploaded.public_id, imageResourceType: uploaded.resource_type,
      ...imageDetails({ ...uploaded, hash: image.hash, sourceUrl: image.sourceUrl, sourceKind: null }),
    } }, { timestamps: false });
    converted = result.matchedCount > 0;
  } catch (error) { await discard(); throw error; }
  if (!converted) { await discard(); return; }
  await scheduleColors(payload.contentId);
  await scheduleEmbedding(payload.contentId);
}
