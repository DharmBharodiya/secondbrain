import type { ContentItem } from "../api/types";
import type { TrailStep } from "../../../backend/src/shared/trails";
import { displayTitle } from "./content";

export const itemCount = (count: number) => `${count} ${count === 1 ? "item" : "items"}`;
export const trailUrl = (slug: string) => `${window.location.origin}/t/${slug}`;
/** A step made from a saved item, shaped like the ones the API returns. */
export function toStep(item: ContentItem): TrailStep {
  return {
    contentId: item._id, note: "", sharing: item.sharing,
    item: { id: item._id, displayTitle: displayTitle(item), type: item.type, thumbnail: item.imageUrl || item.meta?.thumbnailUrl || "", siteName: item.meta?.siteName ?? "", link: item.link },
  };
}
