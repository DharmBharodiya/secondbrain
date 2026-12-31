import { useContext, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { X } from "lucide-react";
import { HexColorPicker } from "react-colorful";
import { AuthContext } from "../../Context/AuthContext";
import { colorHex, colorName, parseHex } from "../../lib/colors";

const customStart = "#ff7a00";
const wheel = "conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #d946ef, #ef4444)";

/** `onChange` gets `replace` when the color only corrects the previous one, so that one visit to the picker is one step back. */
export default function ColorPicker({ value, onChange }: { value: string | null; onChange: (value: string | null, replace: boolean) => void }) {
  const { theme } = useContext(AuthContext);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string>();
  // What is being typed. Undefined shows the current color.
  const [text, setText] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const applied = useRef(false);
  const inputId = useId(), errorId = useId();

  // The draft stays on screen until the filter has caught up with it.
  if (draft && draft === value) setDraft(undefined);
  const apply = (color: string) => {
    if (color === value) return;
    onChange(color, applied.current); applied.current = true;
  };
  // Dragging reports every color it passes over, so wait until it rests.
  const applyDraft = useEffectEvent(apply);
  useEffect(() => {
    if (!draft) return;
    const timer = setTimeout(() => applyDraft(draft), 300);
    return () => clearTimeout(timer);
  }, [draft]);

  const applyText = () => {
    if (!text?.trim()) { setText(undefined); return; }
    const hex = parseHex(text);
    if (!hex) { setInvalid(true); return; }
    setText(undefined); setDraft(hex); apply(hex);
  };
  const reset = () => { setDraft(undefined); setText(undefined); setInvalid(false); };
  const changeOpen = (next: boolean) => {
    if (next) applied.current = false;
    else {
      // Closing right after a choice must not lose it.
      const last = (text && parseHex(text)) || draft;
      if (last) apply(last);
    }
    reset(); setOpen(next);
  };
  const clear = () => { onChange(null, false); reset(); setOpen(false); };

  const shown = draft ?? (value ? colorHex(value) : undefined);
  const label = value ? `Filter by color: ${colorName(value)}, change` : "Filter by color";
  return <Popover.Root open={open} onOpenChange={changeOpen}>
    <Popover.Trigger type="button" aria-label={label} title={label}
      className="dashboard-color mr-2 flex shrink-0 cursor-pointer items-center justify-center rounded-full border border-current">
      <span data-swatch aria-hidden="true" className="size-7 rounded-full border border-gray-500" style={{ background: shown ?? wheel }} />
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Content aria-label="Filter by color" sideOffset={8} collisionPadding={12}
        className={`color-popover z-[50010] w-[232px] rounded-xl border p-4 text-sm shadow-xl ${theme === "dark" ? "border-white/20 bg-neutral-900 text-white" : "border-gray-200 bg-white text-gray-900"}`}>
        <HexColorPicker color={shown ?? customStart} onChange={color => { setText(undefined); setInvalid(false); setDraft(color); }} />
        <label htmlFor={inputId} className="mt-3 mb-1 block">Hex color</label>
        <div className="flex items-center gap-2">
          <input id={inputId} value={text ?? shown ?? ""} placeholder={customStart} maxLength={9} autoComplete="off" spellCheck={false}
            aria-invalid={invalid} aria-describedby={errorId}
            onChange={event => {
              const typed = event.target.value, hex = parseHex(typed);
              setText(typed); setInvalid(false);
              // Three digits may be the start of six, so those wait for Enter or for leaving the field.
              setDraft(hex && typed.trim().replace("#", "").length === 6 ? hex : undefined);
            }}
            onBlur={applyText} onKeyDown={event => { if (event.key === "Enter") applyText(); }}
            className="h-10 w-0 min-w-0 flex-1 rounded-md border border-gray-500 bg-transparent px-2 font-mono placeholder:text-gray-500 dark:placeholder:text-gray-400" />
          {value && <button type="button" onClick={clear} className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-gray-500 px-2"><X size={16} aria-hidden="true" />Clear</button>}
        </div>
        <p id={errorId} role="status" className={`mt-2.5 min-h-4 text-xs ${theme === "dark" ? "text-red-300" : "text-red-700"}`}>{invalid && "Use a color like #ff7a00."}</p>
      </Popover.Content>
    </Popover.Portal>
  </Popover.Root>;
}
