import { useContext } from "react";
import { X } from "lucide-react";
import { AuthContext } from "../../Context/AuthContext";
import { useEchoes } from "../../hooks/useEchoes";
import EchoList from "./EchoList";

interface Props { contentId: string; onOpenItem: (id: string) => Promise<void>; onClose: () => void }
// Mount with the item's ID as key, so that each save gets its own waiting time.
export default function EchoStrip({ contentId, onOpenItem, onClose }: Props) {
  const { token, theme } = useContext(AuthContext);
  const state = useEchoes(token ?? "", contentId, { poll: true });
  const count = state.echoes.length;
  const heading = count ? `Echoes - ${count === 1 ? "1 thing you saved that feels" : `${count} things you saved that feel`} related` : "";
  const leave = () => document.querySelector<HTMLElement>('[aria-label="Add content"]')?.focus();
  return <>
    {/* Present before the text arrives, or screen readers would not announce it. */}
    <p aria-live="polite" className="sr-only">{heading}</p>
    {count > 0 && <section aria-label="Echoes" className={`fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 rounded-xl border border-orange-600 p-3 shadow-xl md:right-32 md:bottom-6 md:left-auto md:w-[36rem] ${theme === "dark" ? "bg-neutral-900 text-white" : "bg-white text-black"}`}>
      <div className="mb-2 flex items-center gap-2">
        <h2 className="flex-1 text-sm font-semibold">{heading}</h2>
        <button type="button" aria-label="Close echoes" className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-gray-500/20 md:size-8" onClick={() => { leave(); onClose(); }}><X size={18} aria-hidden="true" /></button>
      </div>
      <EchoList state={state} onOpenItem={onOpenItem} onEmptied={leave} className="flex gap-2 overflow-x-auto p-1" cardClassName="w-52 shrink-0 md:w-auto md:flex-1 md:shrink" />
    </section>}
  </>;
}
