import type { Types } from "mongoose";

export const contentProjection = "_id title type link notes tags imageUrl sharing createdAt updatedAt";
export interface PopulatedTag { _id: Types.ObjectId; title: string }
interface ContentRecord {
  _id: Types.ObjectId; title?: string | null; type?: string | null;
  link?: string | null; notes?: string | null; tags?: PopulatedTag[];
  imageUrl?: string | null; sharing?: string | null; createdAt?: Date; updatedAt?: Date;
}

// One public contract; absent legacy optional values have stable empty defaults.
export function toContentDTO(content: ContentRecord) {
  return {
    _id: content._id.toString(), title: content.title ?? "", type: content.type ?? "default",
    link: content.link ?? "", notes: content.notes ?? "",
    tags: (content.tags ?? []).map(tag => ({ _id: tag._id.toString(), title: tag.title })),
    imageUrl: content.imageUrl ?? "", sharing: content.sharing ?? "private",
    createdAt: content.createdAt?.toISOString() ?? null,
    updatedAt: (content.updatedAt ?? content.createdAt)?.toISOString() ?? null,
  };
}
