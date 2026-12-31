import type { ContentType } from "../api/types";
import { decodeDataImage, imageProblems, isDataImage } from "../../../backend/src/shared/imageLinks";
export { isDataImage };
export { detectType, displayTitle } from "../../../backend/src/shared/urls";
// A capture is a link only when it is one whole URL; URL() would silently absorb inner whitespace.
export function captureUrl(value: string) {
  const text = value.trim();
  if (/\s/.test(text)) return "";
  try { const url = new URL(text); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? text : ""; }
  catch { return ""; }
}
/** Turns pasted image data into a file to upload. Null if the text is something else. */
export function readPastedImage(text: string): { file: File } | { error: string } | null {
  if (!isDataImage(text)) return null;
  const image = decodeDataImage(text);
  if ("problem" in image) return { error: `This image can't be saved: ${imageProblems[image.problem]}.` };
  return { file: new File([image.bytes], `pasted-image.${image.type.slice("image/".length)}`, { type: image.type }) };
}
export const typeLabels: Record<ContentType, string> = { youtube: "YouTube", twitter: "X", instagram: "Instagram", pinterest: "Pinterest", spotify: "Spotify", article: "Website", default: "Website", note: "Note", quote: "Quote", image: "Image" };
