import { fileTypeFromBuffer } from "file-type";
import sharp from "sharp";
import { colorBuckets, type ColorBucket } from "../../shared/colors.js";
import { bucketOf } from "./buckets.js";
import { deltaE2000, hexToLab, labToHex, rgbToLab, type Lab } from "./lab.js";

export interface PaletteColor { hex: string; lab: Lab; weight: number }
/** Colors with less of the image than this are stored, but do not count in a search. */
export const MIN_MATCH_WEIGHT = 0.1;
const MAX_COLORS = 5, SIZE = 64, SEED = 20261230, MAX_ROUNDS = 30;
// Clusters closer than this look like shades of one color, such as noise or JPEG artifacts on a plain background.
const MERGE_DISTANCE = 8;
// Mostly the blurred edges between two areas.
const MIN_WEIGHT = 0.02;
// Decoded pixels, not bytes: a small file can hold a huge image. Four bytes each is 160 MB at most.
const MAX_PIXELS = 40_000_000;
// The formats that can be uploaded. SVG is left out, because rendering it means running someone else's document.
const decodable = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
/** The image cannot be used, now or later, so the job does not try again. */
export class UnusableImageError extends Error {
  constructor() { super("Image cannot be decoded."); this.name = "UnusableImageError"; }
}

// Small servers have little memory, and the worker decodes one image at a time.
sharp.cache(false);
sharp.concurrency(1);

/** RGBA, 64 x 64. The shape is not kept, since only the share of each color matters. */
async function readPixels(bytes: Uint8Array) {
  const type = await fileTypeFromBuffer(bytes).catch(() => undefined);
  if (!type || !decodable.has(type.mime)) throw new UnusableImageError();
  try {
    // The linear filter never goes beyond the colors that are there, unlike sharper ones.
    return await sharp(bytes, { limitInputPixels: MAX_PIXELS, sequentialRead: true }).timeout({ seconds: 20 })
      .resize(SIZE, SIZE, { fit: "fill", kernel: "linear" }).toColourspace("srgb").ensureAlpha().raw({ depth: "uchar" }).toBuffer();
  } catch { throw new UnusableImageError(); }
}

// Mulberry32, a small seeded generator: the same image always gives the same palette.
function seededRandom(state: number) {
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const squaredDistance = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** k-means++ starting points, each likely to be far from the ones before. Fewer than asked if there are fewer colors. */
function startingPoints(points: Lab[], random: () => number) {
  const centers = [points[Math.floor(random() * points.length)]!];
  const distances = points.map(point => squaredDistance(point, centers[0]!));
  while (centers.length < MAX_COLORS) {
    const total = distances.reduce((sum, value) => sum + value, 0);
    if (total === 0) break;
    let left = random() * total, index = 0;
    while (index < points.length - 1 && (left -= distances[index]!) > 0) index++;
    const center = points[index]!;
    centers.push(center);
    points.forEach((point, i) => { distances[i] = Math.min(distances[i]!, squaredDistance(point, center)); });
  }
  return centers;
}
interface Cluster { center: Lab; count: number }
function cluster(points: Lab[]): Cluster[] {
  let clusters: Cluster[] = startingPoints(points, seededRandom(SEED)).map(center => ({ center, count: 0 }));
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const sums = clusters.map(() => ({ L: 0, a: 0, b: 0, count: 0 }));
    for (const point of points) {
      let nearest = 0, best = Infinity;
      clusters.forEach(({ center }, index) => { const distance = squaredDistance(point, center); if (distance < best) { best = distance; nearest = index; } });
      const sum = sums[nearest]!;
      sum.L += point[0]; sum.a += point[1]; sum.b += point[2]; sum.count++;
    }
    const next = sums.map(({ L, a, b, count }, index): Cluster => ({ center: count ? [L / count, a / count, b / count] : clusters[index]!.center, count }));
    const moved = next.some(({ center }, index) => squaredDistance(center, clusters[index]!.center) > 1e-6);
    clusters = next;
    if (!moved) break;
  }
  return clusters.filter(({ count }) => count > 0);
}
function mergeSimilar(clusters: Cluster[]) {
  const merged = [...clusters];
  while (merged.length > 1) {
    let closest = { distance: Infinity, i: 0, j: 0 };
    for (let i = 0; i < merged.length; i++) for (let j = i + 1; j < merged.length; j++) {
      const distance = deltaE2000(merged[i]!.center, merged[j]!.center);
      if (distance < closest.distance) closest = { distance, i, j };
    }
    if (closest.distance >= MERGE_DISTANCE) break;
    const [other] = merged.splice(closest.j, 1), one = merged[closest.i]!, count = one.count + other!.count;
    const mean = (axis: 0 | 1 | 2) => (one.center[axis] * one.count + other!.center[axis] * other!.count) / count;
    merged[closest.i] = { center: [mean(0), mean(1), mean(2)], count };
  }
  return merged;
}

const round = (value: number, digits: number) => Number(value.toFixed(digits));
/** Up to five colors, largest first. Empty if the image is fully transparent. */
export async function extractPalette(bytes: Uint8Array): Promise<PaletteColor[]> {
  const pixels = await readPixels(bytes), points: Lab[] = [];
  // Transparent areas have no color of their own.
  for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3]! >= 128) points.push(rgbToLab(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!));
  if (!points.length) return [];
  return mergeSimilar(cluster(points)).map(({ center, count }) => {
    const hex = labToHex(center);
    // From the hex color, so that the two always agree.
    return { hex, lab: hexToLab(hex).map(value => round(value, 2)) as Lab, weight: round(count / points.length, 4) };
  }).filter(({ weight }) => weight >= MIN_WEIGHT).sort((a, b) => b.weight - a.weight || a.hex.localeCompare(b.hex));
}

/** The buckets an item is found under, in the order the app shows them. */
export function bucketsOf(palette: PaletteColor[]): ColorBucket[] {
  const found = new Set(palette.filter(({ weight }) => weight >= MIN_MATCH_WEIGHT).map(({ lab }) => bucketOf(lab)));
  return colorBuckets.filter(bucket => found.has(bucket));
}
