import { useContext, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import type { RevisitAction, RevisitEntry } from "../../../../backend/src/shared/revisit";
import { ApiError } from "../../api/client";
import { AuthContext } from "../../Context/AuthContext";
import { useBoardSharing, useSetVisibility } from "../../hooks/useContentQueries";
import { useDecideRevisit, useRevisitToday } from "../../hooks/useRevisit";
import Thumbnail from "../ui/Thumbnail";

const actions: { action: RevisitAction; label: string }[] = [{ action: "done", label: "Done" }, { action: "later", label: "Later" }, { action: "letgo", label: "Let go" }];
const button = "min-h-11 cursor-pointer rounded-md border border-gray-400 px-3 text-sm hover:border-orange-700";
const formatNextList = (value: string) => new Date(value).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

/** `sharing` is present only if the item was still visible to others when it was let go. */
interface Toast { id: string; title: string; message: string; sharing?: "public" | "private"; onBoard: boolean; trails: number }
function stillPublic(onBoard: boolean, trails: number) {
  const inTrails = trails ? `in ${trails} public ${trails === 1 ? "trail" : "trails"}` : "";
  if (onBoard) return `This is still on your public board${inTrails && ` and ${inTrails}`}.`;
  return inTrails && `This is still visible ${inTrails}.`;
}

interface Props { onOpenItem: (id: string) => Promise<void>; onSettings: () => void; onBack: () => void }
export default function RevisitList({ onOpenItem, onSettings, onBack }: Props) {
  const { token, theme } = useContext(AuthContext);
  const { data, isPending, isError, refetch } = useRevisitToday(token ?? "");
  const decision = useDecideRevisit();
  const visibility = useSetVisibility();
  const { data: board } = useBoardSharing(token ?? "");
  const heading = useRef<HTMLHeadingElement>(null);
  const [toast, setToast] = useState<Toast>();
  const [error, setError] = useState("");
  // The server says where the item can still be seen. The board is no longer mentioned if its sharing is turned off meanwhile.
  const notice = toast?.sharing === "private" ? "It is now private."
    : toast?.sharing === "public" ? stillPublic(toast.onBoard && board?.enabled !== false, toast.trails) : "";
  const reducedMotion = useReducedMotion();
  const waiting = data?.entries.filter(entry => !entry.action) ?? [];

  const decide = async ({ item }: RevisitEntry, action: RevisitAction) => {
    if (!token) return;
    setError(""); setToast(undefined);
    // The card is about to disappear along with the focused button. Undo comes right after the heading.
    heading.current?.focus();
    try {
      const { message, onPublicBoard = false, publicTrailCount = 0 } = await decision.mutateAsync({ token, contentId: item.id, action });
      setToast({ id: item.id, title: item.displayTitle, message, onBoard: onPublicBoard, trails: publicTrailCount, ...(onPublicBoard || publicTrailCount ? { sharing: "public" } : {}) });
    } catch (cause) { setError(`Unable to update ${item.displayTitle}. ${cause instanceof Error ? cause.message : "Try again."}`); }
  };
  const undo = async () => {
    if (!token || !toast) return;
    setError(""); setToast(undefined); heading.current?.focus();
    try { await decision.mutateAsync({ token, contentId: toast.id, action: "undo" }); }
    catch (cause) { setError(`Unable to undo that for ${toast.title}. ${cause instanceof Error ? cause.message : "Try again."}`); }
  };
  const makePrivate = async () => {
    if (!token || !toast || visibility.isPending) return;
    const { id, title } = toast;
    // By then the message may be about another item, or closed.
    const setSharing = (sharing: Toast["sharing"]) => setToast(current => current?.id === id && current.sharing ? { ...current, sharing } : current);
    // The button disappears while it has the focus.
    setError(""); setSharing("private"); heading.current?.focus();
    try { await visibility.mutateAsync({ token, contentId: id, sharing: "private" }); }
    catch (cause) { setSharing("public"); setError(`${title} is still public. ${cause instanceof Error ? cause.message : "Try again."}`); }
  };
  const open = async ({ item }: RevisitEntry) => {
    setError("");
    try { await onOpenItem(item.id); }
    catch (cause) { setError(cause instanceof ApiError && cause.status === 404 ? "This item has been deleted." : "Unable to open this item. Try again."); }
  };

  return <section aria-labelledby="revisit-heading" className="w-full max-w-3xl min-w-0 pb-24">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 id="revisit-heading" ref={heading} tabIndex={-1} data-focus-fallback className="font-advercase text-xl">Revisit</h2>
      {/* Fixed to the bottom of the screen, but next after the heading for the keyboard. */}
      {toast && <div data-testid="revisit-toast" className={`fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-xl border border-orange-600 p-3 text-sm shadow-xl ${theme === "dark" ? "bg-neutral-900 text-white" : "bg-white text-black"}`}>
        <div className="min-w-0 flex-1">
          <p><span className="block truncate font-semibold">{toast.title}</span> {toast.message}</p>
          {notice && <p>{notice}</p>}
          {notice && toast.sharing === "public" && <button type="button" className="min-h-11 cursor-pointer font-semibold underline" onClick={() => { void makePrivate(); }}>Make private too</button>}
        </div>
        <button type="button" aria-label={`Undo: ${toast.title}`} className="min-h-11 shrink-0 cursor-pointer px-2 font-semibold underline" onClick={() => { void undo(); }}>Undo</button>
        <button type="button" aria-label="Close message" className="flex size-11 shrink-0 cursor-pointer items-center justify-center" onClick={() => { heading.current?.focus(); setToast(undefined); }}><X size={18} aria-hidden="true" /></button>
      </div>}
      <button type="button" className="min-h-11 underline" onClick={onBack}>Back to library</button>
    </div>
    {/* Present before the text arrives, or screen readers would not announce it. */}
    <p role="status" className="sr-only">{toast ? `${toast.title}: ${toast.message}${notice && ` ${notice}`}` : ""}</p>
    {error && <p role="alert" className="mb-3">{error}</p>}
    {isError && !data ? <div role="alert">Unable to load today's list. <button type="button" className="underline" onClick={() => { void refetch(); }}>Retry</button></div>
      : isPending ? <p role="status">Loading today's list...</p>
      : !data?.enabled ? <p>Revisit is turned off. <button type="button" className="min-h-11 cursor-pointer underline" onClick={onSettings}>Turn it on in Settings</button></p>
      : !waiting.length && <div>
        <p className="font-advercase text-xl">{data.entries.length ? "All done for today" : "Nothing to revisit today"}</p>
        <p className="mt-2">Your next list arrives on {formatNextList(data.nextListAt)}.</p>
      </div>}
    <ul className="flex flex-col gap-4">
      <AnimatePresence initial={false}>
        {data?.enabled && waiting.map(entry => {
          const { item, reason, opened } = entry;
          return <motion.li key={item.id} exit={{ opacity: 0, x: reducedMotion ? 0 : 60, pointerEvents: "none" }} transition={{ duration: reducedMotion ? 0 : 0.2 }}
            className="flex min-w-0 flex-col gap-3 rounded-2xl bg-white p-4 text-black sm:flex-row">
            <Thumbnail key={item.thumbnail} src={item.thumbnail} className="size-24" />
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold wrap-anywhere">{item.displayTitle}</h3>
              <p className="mt-1 text-sm text-gray-700 wrap-anywhere">{opened ? "You opened this today. What should happen to it next?" : reason}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" aria-label={`Open: ${item.displayTitle}`} className="min-h-11 cursor-pointer rounded-md bg-orange-700 px-4 text-sm text-white" onClick={() => { void open(entry); }}>Open</button>
                {actions.map(({ action, label }) => <button key={action} type="button" aria-label={`${label}: ${item.displayTitle}`} className={button} onClick={() => { void decide(entry, action); }}>{label}</button>)}
              </div>
            </div>
          </motion.li>;
        })}
      </AnimatePresence>
    </ul>
  </section>;
}
