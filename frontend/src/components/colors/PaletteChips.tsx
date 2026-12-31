import type { ContentItem } from "../../api/types";

/** The colors of an item's image, each as wide as its share of the image. */
export default function PaletteChips({ palette, onPick }: { palette: NonNullable<ContentItem["palette"]>; onPick: (hex: string) => void }) {
  return <div role="group" aria-label="Colors in the image" className="my-3 flex h-11 w-full gap-1.5">
    {palette.map(({ hex, weight }) => <button key={hex} type="button" data-swatch title={hex} aria-label={`Find items with the color ${hex}, ${Math.round(weight * 100)}% of this image`} onClick={() => onPick(hex)}
      className="min-w-6 basis-0 cursor-pointer rounded-md border border-gray-500" style={{ backgroundColor: hex, flexGrow: weight * 100 }} />)}
  </div>;
}
