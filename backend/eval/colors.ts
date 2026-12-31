import sharp from "sharp";
import type { PaletteColor } from "../src/modules/colors/buckets.js";
import { extractPalette } from "../src/modules/colors/palette.js";
import { deltaE2000, hexToLab, rgbToLab, type Lab } from "../src/modules/colors/lab.js";

// Images made here, so the right answer is known. Nothing is downloaded.
export interface Area { hex: string; share: number }
export type Kind = "solid" | "split" | "gradient" | "photo";
export interface Case { name: string; kind: Kind; format: "png" | "jpeg"; areas: Area[]; noise?: number; shade?: number; vertical?: boolean }

/** The most each kind may be off by. `color` is a CIEDE2000 distance and `weight` a share of the image. */
export const limits: Record<Kind, { color: number; weight: number }> = {
  solid: { color: 1, weight: 0.01 },
  split: { color: 2, weight: 0.03 },
  photo: { color: 6, weight: 0.06 },
  // A gradient has no areas, so only `color` applies: how far its pixels are from the nearest palette color, on average.
  gradient: { color: 6, weight: 1 },
};

const solid = (name: string, hex: string, format: Case["format"] = "png"): Case => ({ name, kind: "solid", format, areas: [{ hex, share: 1 }] });
const split = (name: string, areas: [string, number][], format: Case["format"] = "png", vertical = false): Case => ({ name, kind: "split", format, vertical, areas: areas.map(([hex, share]) => ({ hex, share })) });
const gradient = (name: string, from: string, to: string): Case => ({ name, kind: "gradient", format: "png", areas: [{ hex: from, share: 0.5 }, { hex: to, share: 0.5 }] });
const photo = (name: string, areas: [string, number][], noise = 14, shade = 24): Case => ({ name, kind: "photo", format: "jpeg", noise, shade, vertical: true, areas: areas.map(([hex, share]) => ({ hex, share })) });

export const cases: Case[] = [
  solid("red", "#dc2626"), solid("orange", "#ff7a00"), solid("yellow", "#facc15"), solid("green", "#16a34a", "jpeg"), solid("teal", "#14b8a6"), solid("blue", "#2563eb", "jpeg"),
  solid("purple", "#9333ea"), solid("pink", "#ec4899", "jpeg"), solid("brown", "#8b4513"), solid("black", "#000000"), solid("white", "#ffffff"), solid("gray", "#808080", "jpeg"),
  split("orange 70, navy 30", [["#ff7a00", 0.7], ["#1e3a8a", 0.3]]), split("white 85, red 15", [["#ffffff", 0.85], ["#dc2626", 0.15]]),
  split("black 88, yellow 12", [["#0a0a0a", 0.88], ["#facc15", 0.12]], "jpeg"), split("teal 60, pink 40", [["#0f766e", 0.6], ["#f9a8d4", 0.4]], "jpeg", true),
  split("two greens, 65 and 35", [["#14532d", 0.65], ["#86efac", 0.35]]), split("gray 55, blue 45", [["#9ca3af", 0.55], ["#2563eb", 0.45]], "png", true),
  split("white 50, brown 30, green 20", [["#f8fafc", 0.5], ["#7c4a21", 0.3], ["#16a34a", 0.2]]),
  gradient("orange to pink", "#ff7a00", "#ec4899"), gradient("black to white", "#000000", "#ffffff"), gradient("blue to teal", "#1d4ed8", "#2dd4bf"), gradient("yellow to purple", "#facc15", "#7e22ce"),
  photo("beach", [["#7cb9e8", 0.5], ["#1f6f8b", 0.2], ["#d9b98a", 0.3]]), photo("forest", [["#2f5d34", 0.6], ["#5b3a21", 0.25], ["#cfe3ee", 0.15]]),
  photo("sunset", [["#e8743b", 0.55], ["#2b1b2e", 0.45]]), photo("plate on wood", [["#8a5a34", 0.6], ["#efece4", 0.28], ["#b3261e", 0.12]]),
  photo("night street", [["#14161f", 0.75], ["#d99a2b", 0.25]]), photo("fog, very noisy", [["#a9b1b6", 0.65], ["#4d5a52", 0.35]], 28),
];

function randomNormal(seed: number) {
  // Park and Miller's generator, then Box and Muller's transform.
  const uniform = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
}
const width = 480, height = 320;
const channels = (hex: string) => [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16));
const cell = 16; // Larger than the pixels left after downscaling, so this texture is not simply averaged away.
/** Raw RGB. Photos get light that falls off across the frame, blotches of lighter and darker texture, and noise in every pixel. */
export function draw({ kind, areas, noise = 0, shade = 0, vertical = false }: Case) {
  const pixels = Buffer.alloc(width * height * 3), normal = randomNormal(7);
  const texture = Array.from({ length: (width / cell) * (height / cell) }, () => noise * normal());
  const colors = areas.map(area => channels(area.hex));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const position = vertical ? (y + 0.5) / height : (x + 0.5) / width, light = shade * (0.5 - (x + 0.5) / width) + texture[Math.floor(y / cell) * (width / cell) + Math.floor(x / cell)]!;
    let index = 0;
    for (let end = areas[0]!.share; index < areas.length - 1 && position >= end; end += areas[++index]!.share) { /* next area */ }
    for (let channel = 0; channel < 3; channel++) {
      const base = kind === "gradient" ? colors[0]![channel]! * (1 - position) + colors[1]![channel]! * position : colors[index]![channel]!;
      pixels[(y * width + x) * 3 + channel] = Math.round(Math.min(255, Math.max(0, base + light + (noise ? noise * normal() : 0))));
    }
  }
  return pixels;
}
export const encode = (pixels: Buffer, format: Case["format"]) => {
  const image = sharp(pixels, { raw: { width, height, channels: 3 } });
  return (format === "png" ? image.png() : image.jpeg({ quality: 78 })).toBuffer();
};

export interface Score { palette: PaletteColor[]; color: number; dominant: number; weight: number; passed: boolean }
export async function score(item: Case): Promise<Score> {
  const pixels = draw(item), palette = await extractPalette(await encode(pixels, item.format));
  const nearest = (lab: Lab, options: { lab: Lab }[]) => options.reduce((best, option, index) => {
    const distance = deltaE2000(lab, option.lab);
    return distance < best.distance ? { distance, index } : best;
  }, { distance: Infinity, index: -1 });
  const limit = limits[item.kind];
  if (item.kind === "gradient") {
    const distances: number[] = [];
    // One row is enough: they are all the same.
    for (let x = 0; x < width; x++) distances.push(nearest(rgbToLab(pixels[x * 3]!, pixels[x * 3 + 1]!, pixels[x * 3 + 2]!), palette).distance);
    const color = distances.reduce((sum, value) => sum + value, 0) / width;
    const dominant = Math.min(...Array.from({ length: width }, (_, x) => deltaE2000(palette[0]!.lab, rgbToLab(pixels[x * 3]!, pixels[x * 3 + 1]!, pixels[x * 3 + 2]!))));
    return { palette, color, dominant, weight: 0, passed: color <= limit.color && dominant <= limit.color };
  }
  const areas = item.areas.map(area => ({ ...area, lab: hexToLab(area.hex) }));
  // An area may be split into shades, so its weight is the total of the palette colors that are closest to it.
  const weights = areas.map(() => 0);
  for (const { lab, weight } of palette) weights[nearest(lab, areas).index]! += weight;
  const color = Math.max(...areas.map(({ lab }) => nearest(lab, palette).distance));
  const dominant = deltaE2000(areas[0]!.lab, palette[0]!.lab), weight = Math.max(...areas.map(({ share }, index) => Math.abs(share - weights[index]!)));
  return { palette, color, dominant, weight, passed: Math.max(color, dominant) <= limit.color && weight <= limit.weight };
}
