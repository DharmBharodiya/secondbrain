import { colorBuckets, type ColorBucket } from "../../shared/colors.js";
import { chromaOf, hueOf, type Lab } from "./lab.js";

export interface PaletteColor { hex: string; lab: Lab; weight: number }
/** Colors with less of the image than this are stored, but do not count in a search. */
export const MIN_MATCH_WEIGHT = 0.1;

// Every color has exactly one bucket. The rules and their reasons are in docs/COLOR_SEARCH.md; keep them in step.
// Changing them does not change stored colorBuckets: items then need their colors extracted again.
export function bucketOf(lab: Lab): ColorBucket {
  const [L] = lab, C = chromaOf(lab), h = hueOf(lab);
  // The darker a color is, the more chroma it needs before it stops looking black.
  if (C < 3 * (20 - L)) return "black";
  if (L >= 90 && C < 15) return "white";
  if (C < 12) return "gray";

  if (h >= 340 || h < 15) return L >= 40 ? "pink" : "red";
  if (h < 44) return L >= 65 ? "pink" : C < 30 ? "brown" : "red";
  // Brown is dark or muted orange, and dark or muted yellow on the orange side.
  if (h < 80) return (L < 65 && C < 70) || (L < 82 && C < 35) ? "brown" : "orange";
  if (h < 92) return L < 65 || (L < 82 && C < 35) ? "brown" : "yellow";
  if (h < 112) return L < 65 ? "green" : "yellow";
  if (h < 165) return "green";
  if (h < 220) return "teal";
  // Lab bends blue towards purple: pure blue is at 306 degrees. Lighter colors at that hue do look purple.
  if (h < 300 || (h < 308 && L < 45)) return "blue";
  return h >= 320 && L >= 55 && C >= 80 ? "pink" : "purple";
}

/** The buckets an item is found under, in the order the app shows them. */
export function bucketsOf(palette: PaletteColor[]): ColorBucket[] {
  const found = new Set(palette.filter(({ weight }) => weight >= MIN_MATCH_WEIGHT).map(({ lab }) => bucketOf(lab)));
  return colorBuckets.filter(bucket => found.has(bucket));
}
