import { useContext, useRef, useState } from "react";
import { AuthContext } from "../../Context/AuthContext";
import ContentPreview from "../../features/content/ContentPreview";
import { useTriageContent } from "../../hooks/useContentQueries";
import { formatContentDate } from "../../lib/dates";
import { displayTitle } from "../../lib/content";
import type { Intent } from "../../lib/intents";
import IntentChips from "../ui/IntentChips";
import type { ContentItem } from "../../api/types";

interface InboxListProps {
  items: ContentItem[]; isPending: boolean; isError: boolean; hasMore: boolean;
  onRetry: () => void; onOpen: (item: ContentItem) => void; onBack: () => void;
}
export default function InboxList({ items, isPending, isError, hasMore, onRetry, onOpen, onBack }: InboxListProps) {
  const { token } = useContext(AuthContext);
  const heading = useRef<HTMLHeadingElement>(null);
  const triage = useTriageContent();
  const [error, setError] = useState("");
  const settle = async (item: ContentItem, intent?: Intent) => {
    if (!token) return;
    setError("");
    // The row is about to disappear along with the focused button.
    heading.current?.focus();
    try { await triage.mutateAsync({ token, contentId: item._id, intent }); }
    catch (cause) { setError(`${displayTitle(item)} is back in your Inbox. ${cause instanceof Error ? cause.message : "Unable to update it."}`); }
  };
  return <section aria-labelledby="inbox-heading" className="order-3 z-10 w-full max-w-3xl min-w-0 md:order-none">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 id="inbox-heading" ref={heading} tabIndex={-1} data-focus-fallback className="font-advercase text-xl">Inbox</h2>
      <button type="button" className="min-h-11 underline" onClick={onBack}>Back to library</button>
    </div>
    {error && <p role="alert" className="mb-3">{error}</p>}
    {isError && !items.length ? <div role="alert">Unable to load your Inbox. <button type="button" className="underline" onClick={onRetry}>Retry</button></div>
      : isPending ? <p role="status">Loading your Inbox...</p>
      : !items.length ? !hasMore && <p role="status" className="font-advercase text-xl">You're all caught up</p>
      : <ul className="flex flex-col gap-4">{items.map(item => {
        const title = displayTitle(item);
        return <li key={item._id} className="grid min-w-0 gap-4 rounded-2xl bg-white p-4 text-black md:grid-cols-[12rem_1fr]">
          <div className="flex max-h-60 min-w-0 justify-center overflow-hidden rounded-xl bg-slate-100 p-1"><ContentPreview item={item} size="grid" /></div>
          <div className="flex min-w-0 flex-col gap-3">
            <div><h3 className="font-semibold break-words">{title}</h3><p className="text-sm text-gray-600">{formatContentDate(item.createdAt)}</p></div>
            <IntentChips label={`What is ${title} for?`} hideLabel value={null} onChange={intent => { if (intent) void settle(item, intent); }} />
            <div className="flex gap-4">
              <button type="button" className="min-h-11 text-orange-700 underline" aria-label={`Open ${title}`} onClick={() => onOpen(item)}>Open</button>
              <button type="button" className="min-h-11 text-orange-700 underline" aria-label={`Mark as seen: ${title}`} onClick={() => { void settle(item); }}>Mark as seen</button>
            </div>
          </div>
        </li>;
      })}</ul>}
  </section>;
}
