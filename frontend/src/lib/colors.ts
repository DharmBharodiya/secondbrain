import { colorBuckets, colorSwatches, isColorBucket, MIN_MATCH_WEIGHT, parseColor } from "../../../backend/src/shared/colors";
export { colorBuckets, colorSwatches, MIN_MATCH_WEIGHT };

/** Finds "color:orange" or "color:#ff7a00" in a search. `unknown` means it is there, but not (yet) a color. */
export function readColorQuery(text: string): { words: string; color: string | null; unknown: boolean } {
  const match = text.match(/(?:^|\s)colou?r:(\S*)/i);
  if (!match) return { words: text, color: null, unknown: false };
  const color = parseColor(match[1]);
  return { words: text.replace(match[0], " ").replace(/\s+/g, " ").trim(), color, unknown: !color };
}
export const colorName = (color: string) => isColorBucket(color) ? color[0].toUpperCase() + color.slice(1) : color;
export const colorHex = (color: string) => isColorBucket(color) ? colorSwatches[color] : color;
/** Black or white, whichever is easier to see on the color. Always at least 4.5:1. */
export function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16) / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}
