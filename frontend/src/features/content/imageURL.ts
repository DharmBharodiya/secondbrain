import type { PreviewProps } from "./types";
import { smallImageUrl } from "../../../../backend/src/shared/images";

export function imageURL(value: string, size: PreviewProps["size"]): string {
  return size === "detail" ? value : smallImageUrl(value);
}
