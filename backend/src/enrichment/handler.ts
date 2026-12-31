import mongoose from "mongoose";
import { ContentModel, JobModel } from "../db.js";
import { enqueue, type Payload } from "../jobs/queue.js";
import { RetryLaterError } from "../jobs/retryLater.js";
import { getLogger } from "../logger.js";
import { safeFetch } from "../integrations/fetcher.js";
import { canonicalizeUrl, detectType } from "../shared/urls.js";
import { scheduleEmbedding } from "../modules/search/embeddings.js";
import { paletteAfterEnrichment, scheduleColors } from "../modules/colors/job.js";
import { fromHtml, fromOEmbed } from "./metadata.js";

export function enrichmentFields(link: string | null | undefined) {
  const canonicalUrl = link ? canonicalizeUrl(link) : "";
  const provider = canonicalUrl ? detectType(canonicalUrl) : "";
  const status: "pending" | "skipped" = canonicalUrl ? "pending" : "skipped";
  return { canonicalUrl, provider, meta: {}, enrichment: { status, ...(status === "pending" ? { requestedAt: new Date() } : {}) } };
}
export async function scheduleEnrichment(contentId: string) {
  try {
    const content = await ContentModel.findById(contentId).select("enrichment.status").lean();
    if (content?.enrichment?.status !== "pending") return;
    const dedupeKey = `enrich:${contentId}`, now = new Date();
    if (await enqueue("enrich-content", { contentId }, { dedupeKey })) return;
    // A backfilled or backed-off job may be due much later than this request. Host cooldowns still apply.
    await JobModel.updateOne({ dedupeKey, status: "queued", runAt: { $gt: now } }, { $set: { runAt: now } });
  }
  catch {
    getLogger().error("Unable to schedule content enrichment.");
    await ContentModel.updateOne({ _id: contentId, "enrichment.status": "pending" }, { $set: { "enrichment.status": "failed", "enrichment.error": "Metadata job could not be scheduled." } }).catch(() => {});
  }
}
export async function reconcileEnrichment(type: string, payload: Payload) {
  if (type === "enrich-content" && typeof payload.contentId === "string" && mongoose.isObjectIdOrHexString(payload.contentId)) await scheduleEnrichment(payload.contentId);
}
export async function enrichContent(payload: Payload) {
  if (typeof payload.contentId !== "string" || !mongoose.isObjectIdOrHexString(payload.contentId)) throw new Error("Invalid enrichment job");
  const content = await ContentModel.findById(payload.contentId).select("link imageUrl meta.thumbnailUrl paletteStatus").lean();
  if (!content?.link) return;
  const input = { _id: content._id, link: content.link };
  try {
    const canonicalUrl = canonicalizeUrl(content.link);
    const provider = detectType(canonicalUrl);
    if (provider === "instagram") {
      await ContentModel.updateOne(input, { $set: { enrichment: { status: "skipped" } } });
      await scheduleEmbedding(payload.contentId);
      return;
    }
    const endpoints: Record<string, string> = { youtube: "https://www.youtube.com/oembed", spotify: "https://open.spotify.com/oembed", twitter: "https://publish.x.com/oembed" };
    let meta;
    if (endpoints[provider]) {
      const endpoint = new URL(endpoints[provider]!);
      endpoint.searchParams.set("url", canonicalUrl); endpoint.searchParams.set("format", "json");
      if (provider === "twitter") endpoint.searchParams.set("omit_script", "1");
      try {
        const result = await safeFetch(endpoint.href);
        if (result.contentType === "application/json") meta = fromOEmbed(result.text, canonicalUrl);
      } catch (error) {
        if (error instanceof RetryLaterError) throw error;
        // Otherwise fall back to the original page, through the same SSRF controls.
      }
    }
    if (!meta) {
      const result = await safeFetch(canonicalUrl);
      if (result.contentType !== "text/html") throw new Error("Expected document metadata");
      meta = fromHtml(result.text, result.url);
    }
    // Fence the result against link edits or deletion while the request was in flight.
    const colors = paletteAfterEnrichment(content, meta.thumbnailUrl);
    const result = await ContentModel.updateOne(input, { $set: { ...colors, meta, canonicalUrl, provider, enrichment: { status: "done", fetchedAt: new Date() } } });
    if (!result.matchedCount && await ContentModel.exists({ _id: content._id, link: { $nin: [null, ""] } })) throw new Error("Enrichment input changed");
    if (colors.paletteStatus === "pending") await scheduleColors(payload.contentId);
    await scheduleEmbedding(payload.contentId);
  } catch (error) {
    // No request was made for this item, so its status is unchanged while it waits.
    if (error instanceof RetryLaterError && !error.countAttempt) throw error;
    await ContentModel.updateOne(input, { $set: { enrichment: { status: "failed", fetchedAt: new Date(), error: "Could not enrich this link." } } });
    // The owner's own words are still worth searching by meaning.
    await scheduleEmbedding(payload.contentId);
    if (error instanceof RetryLaterError) throw error;
    throw new Error("Content enrichment failed.");
  }
}
