import type { ContentItem } from "../../api/types";
import { MIN_MATCH_WEIGHT } from "../../lib/colors";

// Rounded down, so that a color just under the 10% limit is not shown as 10%.
const share = (weight: number) => `${Math.floor(weight * 100 + 1e-9)}% of this image`;
/** The colors of an item's image, each as wide as its share of the image. Those that search ignores are smaller and cannot be clicked. */
export default function PaletteChips({ palette, onPick }: { palette: NonNullable<ContentItem["palette"]>; onPick: (hex: string) => void }) {
  return <div role="group" aria-label="Colors in the image" className="my-3 flex h-11 w-full items-center gap-1.5">
    {palette.map(({ hex, weight }) => {
      const style = { backgroundColor: hex, flexGrow: weight * 100 };
      return weight >= MIN_MATCH_WEIGHT
        ? <button key={hex} type="button" data-swatch title={hex} aria-label={`Find items with the color ${hex}, ${share(weight)}`} onClick={() => onPick(hex)}
          className="h-full min-w-6 basis-0 cursor-pointer rounded-md border border-gray-500" style={style} />
        : <span key={hex} role="img" data-swatch title="Too small to search" aria-label={`${hex}, ${share(weight)}. Too small to search`}
          className="h-5 min-w-3 basis-0 rounded border border-gray-500" style={style} />;
    })}
  </div>;
}
