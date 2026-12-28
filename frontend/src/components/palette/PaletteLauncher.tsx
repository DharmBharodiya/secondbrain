import { lazy, Suspense, useContext, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { TextSearch } from "lucide-react";
import Modal from "../ui/Modal";
import { AuthContext } from "../../Context/AuthContext";
import type { PaletteHandlers } from "./useCommands";
import { isPaletteShortcut, paletteShortcut } from "../../lib/platform";

const CommandPalette = lazy(() => import("./CommandPalette"));

export interface PaletteControl { search: (text: string) => void }
export default function PaletteLauncher({ ref, ...handlers }: PaletteHandlers & { ref?: Ref<PaletteControl> }) {
  const { theme } = useContext(AuthContext);
  const [open, setOpen] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);
  const afterClose = useRef<() => void>(undefined);
  const [initialText, setInitialText] = useState("");
  const shortcut = paletteShortcut();
  useImperativeHandle(ref, () => ({ search: text => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setInitialText(text); setOpen(true);
  } }), []);

  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (!isPaletteShortcut(event)) return;
      event.preventDefault(); // Browsers use this shortcut for their own search bar.
      if (event.repeat) return;
      if (!open) returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setInitialText(""); setOpen(!open);
    };
    document.addEventListener("keydown", toggle);
    return () => document.removeEventListener("keydown", toggle);
  }, [open]);

  return <>
    <button type="button" aria-label="Command palette" aria-haspopup="dialog" aria-keyshortcuts={shortcut.aria}
      className="flex h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full border border-current px-2 text-sm md:mr-2 md:h-10 md:px-3"
      onClick={event => { returnFocus.current = event.currentTarget; setInitialText(""); setOpen(true); }}>
      <TextSearch size={20} aria-hidden="true" />
      <kbd className="hidden whitespace-nowrap font-sans md:inline">{shortcut.label}</kbd>
    </button>
    <Modal open={open} onOpenChange={setOpen} title="Command palette" returnFocus={returnFocus}
      onClosed={() => { const next = afterClose.current; afterClose.current = undefined; next?.(); }}
      className={`fixed inset-0 z-[50001] flex h-dvh flex-col overflow-hidden md:inset-x-0 md:top-[12vh] md:bottom-auto md:mx-auto md:h-auto md:max-h-[70vh] md:w-full md:max-w-xl md:rounded-2xl md:shadow-2xl ${theme === "dark" ? "bg-neutral-900 text-white" : "bg-white text-black"}`}>
      <Suspense fallback={<p role="status" className="p-4">Loading...</p>}>
        <CommandPalette {...handlers} initialText={initialText} close={then => { afterClose.current = then; setOpen(false); }} />
      </Suspense>
    </Modal>
  </>;
}
