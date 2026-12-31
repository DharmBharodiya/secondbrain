import { expect, it } from "vitest";
import sharp from "sharp";
import { colorBuckets, colorSwatches, parseColor, type ColorBucket } from "../src/shared/colors.js";
import { deltaE2000, hexToLab, labToHex, type Lab } from "../src/modules/colors/lab.js";
import { bucketOf, bucketsOf } from "../src/modules/colors/buckets.js";
import { extractPalette, UnusableImageError } from "../src/modules/colors/palette.js";
import { MAX_COLOR_DISTANCE, nearestBuckets } from "../src/modules/colors/query.js";

// CIE Lab (D65) values of the sRGB primaries and secondaries, as published by Bruce Lindbloom's calculator.
it.each<[string, Lab]>([
  ["#ffffff", [100, 0, 0]], ["#000000", [0, 0, 0]], ["#808080", [53.585, 0, 0]], ["#ff0000", [53.241, 80.092, 67.203]], ["#00ff00", [87.735, -86.183, 83.179]],
  ["#0000ff", [32.297, 79.188, -107.86]], ["#ffff00", [97.139, -21.554, 94.478]], ["#00ffff", [91.113, -48.088, -14.131]], ["#ff00ff", [60.324, 98.234, -60.825]],
])("converts %s to its reference Lab value and back", (hex, expected) => {
  hexToLab(hex).forEach((value, axis) => expect(Math.abs(value - expected[axis]!)).toBeLessThan(0.02));
  expect(labToHex(hexToLab(hex))).toBe(hex);
});

// All 34 pairs from Sharma, Wu and Dalal, "The CIEDE2000 Color-Difference Formula" (2005), table 1.
const sharma: [Lab, Lab, number][] = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425], [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615], [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1], [[50, -1.1848, -84.8006], [50, 0, -82.7485], 1], [[50, -0.9009, -85.5211], [50, 0, -82.7485], 1],
  [[50, 0, 0], [50, -1, 2], 2.3669], [[50, -1, 2], [50, 0, 0], 2.3669], [[50, 2.49, -0.001], [50, -2.49, 0.0009], 7.1792], [[50, 2.49, -0.001], [50, -2.49, 0.001], 7.1792],
  [[50, 2.49, -0.001], [50, -2.49, 0.0011], 7.2195], [[50, 2.49, -0.001], [50, -2.49, 0.0012], 7.2195], [[50, -0.001, 2.49], [50, 0.0009, -2.49], 4.8045],
  [[50, -0.001, 2.49], [50, 0.001, -2.49], 4.8045], [[50, -0.001, 2.49], [50, 0.0011, -2.49], 4.7461], [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
  [[50, 2.5, 0], [73, 25, -18], 27.1492], [[50, 2.5, 0], [61, -5, 29], 22.8977], [[50, 2.5, 0], [56, -27, -3], 31.903], [[50, 2.5, 0], [58, 24, 15], 19.4535],
  [[50, 2.5, 0], [50, 3.1736, 0.5854], 1], [[50, 2.5, 0], [50, 3.2972, 0], 1], [[50, 2.5, 0], [50, 1.8634, 0.5757], 1], [[50, 2.5, 0], [50, 3.2592, 0.335], 1],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644], [[63.0109, -31.0961, -5.8663], [62.8187, -29.7946, -4.0864], 1.263],
  [[61.2901, 3.7196, -5.3901], [61.4292, 2.248, -4.962], 1.8731], [[35.0831, -44.1164, 3.7933], [35.0232, -40.0716, 1.5901], 1.8645],
  [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373], [[36.4612, 47.858, 18.3852], [36.2715, 50.5065, 21.2231], 1.4146],
  [[90.8027, -2.0831, 1.441], [91.1528, -1.6435, 0.0447], 1.4441], [[90.9257, -0.5406, -0.9208], [88.6381, -0.8985, -0.7239], 1.5381],
  [[6.7747, -0.2908, -2.4247], [5.8714, -0.0985, -2.2286], 0.6377], [[2.0776, 0.0795, -1.135], [0.9033, -0.0636, -0.5514], 0.9082],
];
it("matches the published CIEDE2000 test data, in both directions", () => {
  expect(sharma).toHaveLength(34);
  for (const [a, b, expected] of sharma) { expect(deltaE2000(a, b)).toBeCloseTo(expected, 4); expect(deltaE2000(b, a)).toBeCloseTo(expected, 4); }
});

it.each<[string, ColorBucket, string[]]>([
  ["near black", "black", ["#000000", "#111111", "#2b2b2b", "#0f172a"]], ["near gray", "gray", ["#333333", "#808080", "#dddddd", "#708090", "#a8a29e"]],
  ["near white", "white", ["#ffffff", "#eeeeee", "#fffafa", "#f5f5dc", "#e6e6fa", "#ffe4e1"]], ["faint but not gray", "blue", ["#add8e6", "#87ceeb"]],
  ["brown", "brown", ["#8b4513", "#6f4e37", "#3e2723", "#a0522d", "#d2b48c", "#b8860b"]], ["orange", "orange", ["#ff7a00", "#ffa500", "#cc5500", "#c2410c", "#ff4500", "#ffdab9"]],
  ["red", "red", ["#ff0000", "#8b0000", "#dc143c"]], ["yellow", "yellow", ["#ffff00", "#ffd700", "#f0e68c"]], ["green", "green", ["#008000", "#808000", "#98ff98", "#9acd32"]],
  ["teal", "teal", ["#008080", "#00ffff", "#40e0d0"]], ["blue", "blue", ["#0000ff", "#000080", "#1e90ff", "#4169e1"]],
  ["purple", "purple", ["#800080", "#4b0082", "#8a2be2", "#8b5cf6"]], ["pink", "pink", ["#ffc0cb", "#ff69b4", "#ff1493", "#ff00ff", "#fa8072"]],
])("puts %s in %s", (_name, bucket, colors) => { expect(colors.map(hex => [hex, bucketOf(hexToLab(hex))])).toEqual(colors.map(hex => [hex, bucket])); });
it("puts every swatch in its own bucket", () => { for (const bucket of colorBuckets) expect(bucketOf(hexToLab(colorSwatches[bucket]))).toBe(bucket); });
it("lists the buckets of colors that cover at least a tenth", () => {
  const color = (hex: string, weight: number) => ({ hex, lab: hexToLab(hex), weight });
  expect(bucketsOf([color("#ffffff", 0.6), color("#0000ff", 0.2), color("#1e90ff", 0.1), color("#ff0000", 0.0999)])).toEqual(["blue", "white"]);
});
it("finds every bucket that can hold a color within the threshold", () => {
  let seed = 1;
  const random = () => (seed = (seed * 48271) % 2147483647) % 256;
  const labs = Array.from({ length: 400 }, () => hexToLab("#" + [random(), random(), random()].map(value => value.toString(16).padStart(2, "0")).join("")));
  for (const wanted of [...labs.slice(0, 25), hexToLab("#ff7a00"), hexToLab("#808080")]) {
    const buckets = nearestBuckets(wanted);
    for (const lab of labs) if (deltaE2000(wanted, lab) < MAX_COLOR_DISTANCE) expect(buckets).toContain(bucketOf(lab));
  }
  expect(nearestBuckets(hexToLab("#ff7a00")).sort()).not.toContain("blue");
});
it("reads names and hex colors, and nothing else", () => {
  expect(["Orange", " #FF7A00 ", "#f80"].map(parseColor)).toEqual(["orange", "#ff7a00", "#ff8800"]);
  for (const value of ["", "beige", "ff7a00", "#ff7a0", "#ggg", "constructor", "orange;"]) expect(parseColor(value)).toBeNull();
});

const picture = (left: string, right: string) => sharp({ create: { width: 70, height: 50, channels: 4, background: left } }).extend({ right: 30, background: right }).png().toBuffer();
it("gives the same palette for the same image, largest color first", async () => {
  const bytes = await picture("#ff7a00", "#1e3a8a"), palette = await extractPalette(bytes);
  expect(palette.map(({ hex }) => bucketOf(hexToLab(hex)))).toEqual(["orange", "blue"]);
  expect(palette[0]!.weight).toBeCloseTo(0.7, 1); expect(palette[1]!.weight).toBeCloseTo(0.3, 1); expect(await extractPalette(bytes)).toEqual(palette);
});
it("ignores transparent areas", async () => {
  expect(await extractPalette(await picture("#dc2626", "#00000000"))).toEqual([expect.objectContaining({ hex: "#dc2626", weight: 1 })]);
  expect(await extractPalette(await picture("#00000000", "#00000000"))).toEqual([]);
});
it("reads grayscale images", async () => {
  expect(await extractPalette(await sharp({ create: { width: 20, height: 20, channels: 3, background: "#808080" } }).toColourspace("b-w").png().toBuffer())).toEqual([expect.objectContaining({ hex: "#808080" })]);
});
it("refuses SVG, broken images and images with too many pixels", async () => {
  const huge = await sharp({ create: { width: 8000, height: 5001, channels: 3, background: "#fff" } }).png().toBuffer();
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9"/></svg>');
  for (const bytes of [svg, Buffer.from("not an image"), (await picture("#fff", "#000")).subarray(0, 60), huge]) await expect(extractPalette(bytes)).rejects.toBeInstanceOf(UnusableImageError);
});
