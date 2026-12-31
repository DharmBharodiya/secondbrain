import { X } from "lucide-react";
import { colorHex, colorName } from "../../lib/colors";

export default function ColorChip({ color, onRemove }: { color: string; onRemove: () => void }) {
  return <button type="button" aria-label={`Remove color filter: ${colorName(color)}`} onClick={onRemove}
    className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-gray-500 bg-white px-3 text-sm text-black hover:border-orange-700">
    <span data-swatch aria-hidden="true" className="size-4 rounded-full border border-gray-500" style={{ backgroundColor: colorHex(color) }} />{colorName(color)}<X size={16} aria-hidden="true" />
  </button>;
}
