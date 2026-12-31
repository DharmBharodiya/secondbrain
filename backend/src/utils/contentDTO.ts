import type { Types } from "mongoose";
import type { ContentMeta } from "../shared/contentSchema.js";
import { isInInbox } from "./inbox.js";

// sourceUrl is read to keep it off public pages, and is not part of the public DTO.
export const publicContentProjection = "_id title type link notes tags imageUrl sharing createdAt updatedAt canonicalUrl provider meta enrichment.status sourceUrl";
export const contentProjection = publicContentProjection + " intent why triagedAt lastOpenedAt openCount archivedAt palette sourceKind imageWidth imageHeight";
export interface PopulatedTag { _id: Types.ObjectId; title: string }
interface ContentRecord {
  _id: Types.ObjectId; title?: string | null; type?: string | null;
  link?: string | null; notes?: string | null; tags?: PopulatedTag[];
  imageUrl?: string | null; sharing?: string | null; createdAt?: Date; updatedAt?: Date;
  canonicalUrl?: string | null; provider?: string | null;
  meta?: { title?: string | null; description?: string | null; siteName?: string | null; author?: string | null; thumbnailUrl?: string | null; publishedAt?: Date | null };
  enrichment?: { status?: string | null };
  intent?: string | null; why?: string | null; triagedAt?: Date | null; lastOpenedAt?: Date | null; openCount?: number | null;
  archivedAt?: Date | null; palette?: { hex: string; weight: number }[] | null;
  sourceUrl?: string | null; sourceKind?: "pasted-image" | null; imageWidth?: number | null; imageHeight?: number | null;
}

// The public board contract; absent legacy optional values have stable empty defaults.
export function toPublicContentDTO(content: ContentRecord) {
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
    // Without a link, this is the source of a copied image, which only the owner sees.
    canonicalUrl: content.sourceUrl && !content.link ? "" : content.canonicalUrl ?? "", provider: content.provider ?? "", meta,
    enrichment: { status: content.enrichment?.status ?? "skipped" },
  };
}

// Intent, why, open history, archiving, colors and where an image came from are private to the owner.
export function toContentDTO(content: ContentRecord) {
  return {
    ...toPublicContentDTO(content), canonicalUrl: content.canonicalUrl ?? "", intent: content.intent ?? null, why: content.why ?? null,
    lastOpenedAt: content.lastOpenedAt?.toISOString() ?? null, openCount: content.openCount ?? 0, inInbox: isInInbox(content),
    archivedAt: content.archivedAt?.toISOString() ?? null,
    palette: (content.palette ?? []).map(({ hex, weight }) => ({ hex, weight })),
    sourceUrl: content.sourceUrl ?? null, sourceKind: content.sourceKind ?? null, imageWidth: content.imageWidth ?? null, imageHeight: content.imageHeight ?? null,
  };
}
