import type { Types } from "mongoose";
import type { ContentMeta } from "../shared/contentSchema.js";

export const contentProjection = "_id title type link notes tags imageUrl sharing createdAt updatedAt canonicalUrl provider meta enrichment.status";
export interface PopulatedTag { _id: Types.ObjectId; title: string }
interface ContentRecord {
  _id: Types.ObjectId; title?: string | null; type?: string | null;
  link?: string | null; notes?: string | null; tags?: PopulatedTag[];
  imageUrl?: string | null; sharing?: string | null; createdAt?: Date; updatedAt?: Date;
  canonicalUrl?: string | null; provider?: string | null;
  meta?: { title?: string | null; description?: string | null; siteName?: string | null; author?: string | null; thumbnailUrl?: string | null; publishedAt?: Date | null };
  enrichment?: { status?: string | null };
}

// One public contract; absent legacy optional values have stable empty defaults.
export function toContentDTO(content: ContentRecord) {
  const meta: ContentMeta = {};
  for (const key of ["title", "description", "siteName", "author", "thumbnailUrl"] as const) {
    const value = content.meta?.[key]; if (typeof value === "string") meta[key] = value;
  }
  if (content.meta?.publishedAt instanceof Date && Number.isFinite(content.meta.publishedAt.getTime())) meta.publishedAt = content.meta.publishedAt.toISOString();
  return {
    _id: content._id.toString(), title: content.title ?? "", type: content.type ?? "default",
    link: content.link ?? "", notes: content.notes ?? "",
    tags: (content.tags ?? []).map(tag => ({ _id: tag._id.toString(), title: tag.title })),
    imageUrl: content.imageUrl ?? "", sharing: content.sharing ?? "private",
    createdAt: content.createdAt?.toISOString() ?? null,
    updatedAt: (content.updatedAt ?? content.createdAt)?.toISOString() ?? null,
    canonicalUrl: content.canonicalUrl ?? "", provider: content.provider ?? "", meta,
    enrichment: { status: content.enrichment?.status ?? "skipped" },
  };
}
