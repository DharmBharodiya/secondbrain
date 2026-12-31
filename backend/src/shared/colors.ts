// The named colors people can filter by, in the order they are shown. The swatches are what each name looks like in the app.
export const colorSwatches = {
  red: "#dc2626", orange: "#f97316", yellow: "#facc15", green: "#16a34a", teal: "#14b8a6", blue: "#2563eb",
  purple: "#9333ea", pink: "#ec4899", brown: "#8b4513", black: "#000000", white: "#ffffff", gray: "#808080",
} as const;
export type ColorBucket = keyof typeof colorSwatches;
export const colorBuckets = Object.keys(colorSwatches) as ColorBucket[];
export const isColorBucket = (value: string): value is ColorBucket => Object.hasOwn(colorSwatches, value);

/** Colors with less of the image than this are stored, but do not count in a search. */
export const MIN_MATCH_WEIGHT = 0.1;

/** A bucket name or a #rgb or #rrggbb color, in one spelling. Null if it is neither. */
export function parseColor(value: string): string | null {
  const color = value.trim().toLowerCase();
  if (isColorBucket(color) || /^#[\da-f]{6}$/.test(color)) return color;
  return /^#[\da-f]{3}$/.test(color) ? "#" + [...color.slice(1)].map(digit => digit + digit).join("") : null;
}
