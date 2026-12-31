export type Lab = [L: number, a: number, b: number];

const channels = (hex: string) => [1, 3, 5].map(start => parseInt(hex.slice(start, start + 2), 16)) as [number, number, number];
const toLinear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const toEncoded = (value: number) => value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
// CIE Lab with the D65 white of sRGB, so that white is exactly (100, 0, 0).
const white = [0.95047, 1, 1.08883] as const;
const epsilon = 216 / 24389, kappa = 24389 / 27;

/** From sRGB channels of 0 to 255. */
export function rgbToLab(red: number, green: number, blue: number): Lab {
  const r = toLinear(red / 255), g = toLinear(green / 255), b = toLinear(blue / 255);
  const f = (value: number) => value > epsilon ? Math.cbrt(value) : (kappa * value + 16) / 116;
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / white[0]);
  const y = f((0.2126729 * r + 0.7151522 * g + 0.072175 * b) / white[1]);
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / white[2]);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export const hexToLab = (hex: string) => rgbToLab(...channels(hex));

/** Colors outside sRGB are clipped channel by channel. */
export function labToHex([L, a, b]: Lab) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inverse = (f: number) => f ** 3 > epsilon ? f ** 3 : (116 * f - 16) / kappa;
  const x = inverse(fx) * white[0], y = inverse(fy) * white[1], z = inverse(fz) * white[2];
  return "#" + [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z, -0.969266 * x + 1.8760108 * y + 0.041556 * z, 0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ].map(value => Math.round(Math.min(1, Math.max(0, toEncoded(value))) * 255).toString(16).padStart(2, "0")).join("");
}

export const chromaOf = ([, a, b]: Lab) => Math.hypot(a, b);
/** Degrees, from 0 up to 360. */
export const hueOf = ([, a, b]: Lab) => (Math.atan2(b, a) * 180 / Math.PI + 360) % 360;

const radians = (degrees: number) => degrees * Math.PI / 180;
/** CIEDE2000 with all weights 1, following Sharma, Wu and Dalal (2005). */
export function deltaE2000(first: Lab, second: Lab) {
  const [L1, a1, b1] = first, [L2, a2, b2] = second;
  const meanC7 = ((chromaOf(first) + chromaOf(second)) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(meanC7 / (meanC7 + 25 ** 7)));
  const p1: Lab = [L1, a1 * (1 + G), b1], p2: Lab = [L2, a2 * (1 + G), b2];
  const C1 = chromaOf(p1), C2 = chromaOf(p2), h1 = hueOf(p1), h2 = hueOf(p2);
  // Hue means nothing without chroma.
  const gray = C1 * C2 === 0;
  let dh = gray ? 0 : h2 - h1;
  if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
  const dL = L2 - L1, dC = C2 - C1, dH = 2 * Math.sqrt(C1 * C2) * Math.sin(radians(dh / 2));
  const L = (L1 + L2) / 2, C = (C1 + C2) / 2;
  const h = gray ? h1 + h2 : Math.abs(h1 - h2) <= 180 ? (h1 + h2) / 2 : h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  const T = 1 - 0.17 * Math.cos(radians(h - 30)) + 0.24 * Math.cos(radians(2 * h)) + 0.32 * Math.cos(radians(3 * h + 6)) - 0.2 * Math.cos(radians(4 * h - 63));
  const SL = 1 + 0.015 * (L - 50) ** 2 / Math.sqrt(20 + (L - 50) ** 2), SC = 1 + 0.045 * C, SH = 1 + 0.015 * C * T;
  const RT = -2 * Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)) * Math.sin(radians(60 * Math.exp(-(((h - 275) / 25) ** 2))));
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}
