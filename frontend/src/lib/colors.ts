import { colorBuckets, colorSwatches, isColorBucket, MIN_MATCH_WEIGHT, parseColor } from "../../../backend/src/shared/colors";
export { colorBuckets, parseColor, MIN_MATCH_WEIGHT };

/** Finds "color:orange" or "color:#ff7a00" in a search. `unknown` means it is there, but not (yet) a color. */
export function readColorQuery(text: string): { words: string; color: string | null; unknown: boolean } {
  const match = text.match(/(?:^|\s)colou?r:(\S*)/i);
  if (!match) return { words: text, color: null, unknown: false };
  const color = parseColor(match[1]);
  return { words: text.replace(match[0], " ").replace(/\s+/g, " ").trim(), color, unknown: !color };
}
export const colorName = (color: string) => isColorBucket(color) ? color[0].toUpperCase() + color.slice(1) : color;
export const colorHex = (color: string) => isColorBucket(color) ? colorSwatches[color] : color;
/** A typed #rgb or #rrggbb color, with or without the "#", as #rrggbb. Null if it is not one. */
export const parseHex = (text: string) => parseColor("#" + text.trim().replace(/^#/, ""));
