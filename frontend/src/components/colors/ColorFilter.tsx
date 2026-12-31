import { useEffect, useId, useState } from "react";
import { Check, X } from "lucide-react";
import { colorBuckets, colorHex, colorName, colorSwatches, inkOn } from "../../lib/colors";

const customStart = "#ff7a00";

/** `onChange` must keep its identity between renders. */
export default function ColorFilter({ value, onChange }: { value: string | null; onChange: (value: string | null) => void }) {
  const id = useId();
  const [picking, setPicking] = useState<string>();
  // The picker reports every color the pointer passes over, so wait until it rests.
  useEffect(() => {
    if (!picking) return;
    const timer = setTimeout(() => { onChange(picking); setPicking(undefined); }, 300);
    return () => clearTimeout(timer);
  }, [picking, onChange]);
  const choose = (color: string | null) => { setPicking(undefined); onChange(color); };

  return <div role="group" aria-labelledby={id} className="z-10 mb-4 w-[90%] min-w-0">
    <p id={id} className="mb-1 text-sm">Filter by color</p>
    <div className="flex flex-wrap items-center gap-1">
      {colorBuckets.map(color => {
        const selected = value === color;
        return <button key={color} type="button" aria-label={colorName(color)} title={colorName(color)} aria-pressed={selected} onClick={() => choose(selected ? null : color)}
          className={`flex size-11 cursor-pointer items-center justify-center rounded-full border-2 ${selected ? "border-current" : "border-transparent"}`}>
          <span data-swatch className="flex size-7 items-center justify-center rounded-full border border-gray-500" style={{ backgroundColor: colorSwatches[color], color: inkOn(colorSwatches[color]) }}>
            {selected && <Check size={16} aria-hidden="true" />}
          </span>
        </button>;
      })}
      <label className="ml-1 inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm">
        <input type="color" value={picking ?? (value ? colorHex(value) : customStart)} onChange={event => setPicking(event.target.value)}
          className="h-8 w-11 cursor-pointer rounded border border-gray-500 bg-transparent p-0.5" />Custom color
      </label>
      {value && <button type="button" aria-label={`Remove color filter: ${colorName(value)}`} onClick={() => choose(null)}
        className="ml-1 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-gray-500 bg-white px-3 text-sm text-black hover:border-orange-700">
        <span data-swatch aria-hidden="true" className="size-4 rounded-full border border-gray-500" style={{ backgroundColor: colorHex(value) }} />{colorName(value)}<X size={16} aria-hidden="true" />
      </button>}
    </div>
  </div>;
}
