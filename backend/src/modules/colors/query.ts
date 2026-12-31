import type { Types } from "mongoose";
import * as z from "zod";
import { ContentModel, StarModel } from "../../db.js";
import { isColorBucket, parseColor, type ColorBucket } from "../../shared/colors.js";
import { contentProjection, toContentDTO, type PopulatedTag } from "../../utils/contentDTO.js";
import { encodeCursor, type Cursor } from "../../utils/pagination.js";
import { bucketOf, MIN_MATCH_WEIGHT } from "./buckets.js";
import { deltaE2000, hexToLab, rgbToLab, type Lab } from "./lab.js";

/** The furthest a palette color may be from the wanted one, as a CIEDE2000 distance. See docs/COLOR_SEARCH.md for how it was chosen. */
export const MAX_COLOR_DISTANCE = 18;
/** Only the owner's newest matches are ranked, which bounds the work of one request. */
export const MAX_COLOR_CANDIDATES = 5000;

export const colorSchema = z.string().max(20).transform((value, context) => {
  const color = parseColor(value);
  if (color === null) context.addIssue({ code: "custom", message: "Use a color name, such as orange, or a hex color, such as #ff7a00." });
  return color ?? z.NEVER;
});

type Filter = Record<string, unknown> & { userId: Types.ObjectId };
type Stored = { weight: number; lab: number[] };
interface ColorQuery { buckets: ColorBucket[]; score: (color: Stored) => number }

// 18 steps in each channel, both ends included: close enough together that no bucket near a color is missed.
let samples: { lab: Lab; bucket: ColorBucket }[] | undefined;
function sampleColors() {
  if (samples) return samples;
  samples = [];
  for (let r = 0; r <= 255; r += 15) for (let g = 0; g <= 255; g += 15) for (let b = 0; b <= 255; b += 15) {
    const lab = rgbToLab(r, g, b);
    samples.push({ lab, bucket: bucketOf(lab) });
  }
  return samples;
}
/** The buckets that hold any color close enough to match, so that filtering by them loses nothing. */
export function nearestBuckets(lab: Lab): ColorBucket[] {
  const found = new Set([bucketOf(lab)]);
  for (const sample of sampleColors()) if (!found.has(sample.bucket) && deltaE2000(lab, sample.lab) <= MAX_COLOR_DISTANCE) found.add(sample.bucket);
  return [...found];
}

function colorQuery(color: string): ColorQuery {
  if (isColorBucket(color)) return { buckets: [color], score: ({ weight, lab }) => bucketOf(lab as Lab) === color ? weight : 0 };
  const wanted = hexToLab(color);
  // Falls evenly from 1 for the same color to 0 at the threshold.
  return { buckets: nearestBuckets(wanted), score: ({ weight, lab }) => weight * Math.max(0, 1 - deltaE2000(wanted, lab as Lab) / MAX_COLOR_DISTANCE) };
}

/** The items in `filter` that have the color, best first: by the best matching palette color, then newest first. */
export async function rankByColor(filter: Filter, color: string) {
  const { buckets, score } = colorQuery(color);
  const rows = await ContentModel.find({ ...filter, colorBuckets: { $in: buckets } })
    .sort({ createdAt: -1 }).limit(MAX_COLOR_CANDIDATES).select("palette createdAt").lean();
  return rows.map(({ _id, createdAt, palette }) => ({
    _id, createdAt: createdAt ?? new Date(0),
    score: Math.max(0, ...(palette ?? []).filter(({ weight }) => weight >= MIN_MATCH_WEIGHT).map(score)),
  })).filter(item => item.score > 0).sort(compare);
}
interface Ranked { _id: Types.ObjectId; createdAt: Date; score: number }
const compare = (a: Ranked, b: Ranked) => b.score - a.score || b.createdAt.getTime() - a.createdAt.getTime() || b._id.toString().localeCompare(a._id.toString());

/** Like readContentPage, but ranked by color. Pages follow on from the last item's place in the ranking. */
export async function readColorPage(filter: Filter, color: string, limit: number, cursor: Cursor | undefined) {
  const ranked = await rankByColor(filter, color);
  const rest = cursor ? ranked.filter(item => compare(item, cursor) > 0) : ranked;
  const ids = rest.slice(0, limit).map(item => item._id), last = rest[limit - 1];
  const [rows, stars] = await Promise.all([
    ContentModel.find({ $and: [filter, { _id: { $in: ids } }] }).select(contentProjection).populate<{ tags: PopulatedTag[] }>("tags", "_id title").lean(),
    StarModel.find({ userId: filter.userId, contentId: { $in: ids } }).select("contentId").lean(),
  ]);
  const byId = new Map(rows.map(row => [row._id.toString(), row]));
  return {
    contents: ids.flatMap(id => { const row = byId.get(id.toString()); return row ? [toContentDTO(row)] : []; }),
    nextCursor: last && rest.length > limit ? encodeCursor(last) : null,
    starredIds: stars.map(star => star.contentId!.toString()),
  };
}
