import { lazy, Suspense, useContext, useImperativeHandle, useRef, type Ref } from "react";
import { MessageCircleQuestion } from "lucide-react";
import Loading from "../Loading";
import Modal from "../ui/Modal";
import { AuthContext } from "../../Context/AuthContext";
import { useAsk } from "./useAsk";

const AskPanel = lazy(() => import("./AskPanel"));

export interface AskControl { ask: (question: string) => void }
interface Props {
  open: boolean; onOpenChange: (open: boolean) => void; ref?: Ref<AskControl>;
  onOpenItem: (id: string) => Promise<void>; onSearch: (question: string) => void; onSettings: () => void;
}
export default function AskLauncher({ open, onOpenChange, ref, onOpenItem, onSearch, onSettings }: Props) {
  const { token, theme } = useContext(AuthContext);
  const state = useAsk(token ?? "");
  const returnFocus = useRef<HTMLElement | null>(null);
  const afterClose = useRef<() => void>(undefined);
  const show = () => {
    if (open) return;
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    onOpenChange(true);
  };
  // Another dialog opens only after this one has given focus back, so that it can restore it too.
  const closeThen = (then: () => void) => { afterClose.current = then; onOpenChange(false); };
  // A question from elsewhere has nothing to do with the conversation that was open.
  useImperativeHandle(ref, () => ({ ask: question => { show(); void state.ask(question, { fresh: true }); } }));

  return <>
    <button type="button" aria-label="Ask Archive" aria-haspopup="dialog" onClick={event => { event.currentTarget.focus(); show(); }}
      className="dashboard-chat bg-accent-fill rounded-full p-3 flex justify-center items-center absolute bottom-10 right-15 cursor-pointer shadow-xl shadow-orange-500 z-50"><MessageCircleQuestion className="w-7 h-7 text-on-accent" /></button>
    <Modal open={open} onOpenChange={onOpenChange} title="Ask Archive" returnFocus={returnFocus}
      onClosed={() => { const next = afterClose.current; afterClose.current = undefined; next?.(); }}
      className={`fixed inset-0 z-[50001] flex h-dvh flex-col overflow-hidden md:left-auto md:w-[28rem] md:shadow-2xl ${theme === "dark" ? "bg-neutral-900 text-white" : "bg-white text-black"}`}>
      <Suspense fallback={<Loading message="Loading panel..." />}>
        <AskPanel state={state} onOpenItem={onOpenItem} onSearch={question => closeThen(() => onSearch(question))} onSettings={() => closeThen(onSettings)} />
      </Suspense>
    </Modal>
  </>;
}
