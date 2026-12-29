import { useEffect, useState } from "react";
import { TRAIL_STEPS_MAX, type TrailStep } from "../../../../backend/src/shared/trails";
import { isRateLimited, rateLimitedMessage } from "../../api/queryClient";
import { useFetchUserContent, useSearchContent } from "../../hooks/useContentQueries";
import { typeLabels } from "../../lib/content";
import { itemCount, toStep } from "../../lib/trails";
import { Input } from "../ui/Fields";
import Thumbnail from "../ui/Thumbnail";
import { field, primaryButton, secondaryButton } from "./styles";
import VisibilityBadge from "./VisibilityBadge";

const SEARCH_MAX = 100;
export default function AddItems({ token, present, onAdd }: { token: string; present: string[]; onAdd: (steps: TrailStep[]) => void }) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  // Kept across searches, in the order they were chosen.
  const [chosen, setChosen] = useState<TrailStep[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input.trim()), 300);
    return () => clearTimeout(timer);
  }, [input]);
  const recent = useFetchUserContent(token, undefined, false);
  const found = useSearchContent(token, search, undefined, false, false);
  const { data: items = [], isPending, isError, error, refetch, hasNextPage, isFetchingNextPage, fetchNextPage } = search ? found : recent;
  const full = present.length + chosen.length >= TRAIL_STEPS_MAX;

  return <form className="flex min-w-0 flex-col gap-3" onSubmit={event => { event.preventDefault(); if (chosen.length) onAdd(chosen); }}>
    <h2 className="pr-10 text-xl font-semibold">Add items</h2>
    {/* Enter in the search field must not add what is chosen so far. */}
    <Input label="Search your archive for items" type="search" placeholder="Search..." maxLength={SEARCH_MAX} className={`${field} w-full`} value={input} onChange={event => setInput(event.target.value)}
      onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
    <p role="status" className="text-sm">{full ? `That's all a trail can hold: ${TRAIL_STEPS_MAX} items.` : `${itemCount(chosen.length)} chosen`}</p>
    {isError && !items.length ? <div role="alert">{isRateLimited(error) ? rateLimitedMessage : "Unable to load items."} <button type="button" className="underline" onClick={() => { void refetch(); }}>Try again</button></div>
      : isPending ? <p>Loading items...</p>
      : !items.length ? <p>{search ? "Nothing found. Try another search." : "Your archive is empty."}</p>
      : <ul aria-label={search ? "Search results" : "Recent items"} className="flex max-h-[50dvh] flex-col gap-1 overflow-y-auto">
        {items.map(item => {
          const step = toStep(item), added = present.includes(item._id), checked = chosen.some(({ contentId }) => contentId === item._id);
          return <li key={item._id}><label className="flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-md p-1 hover:bg-slate-100 has-disabled:cursor-not-allowed">
            <input type="checkbox" className="ml-1 size-5 shrink-0 accent-orange-600" checked={added || checked} disabled={added || (full && !checked)}
              onChange={() => setChosen(current => checked ? current.filter(({ contentId }) => contentId !== item._id) : [...current, step])} />
            <Thumbnail src={step.item.thumbnail} />
            <span className="min-w-0 flex-1"><span className="line-clamp-2 text-sm font-semibold wrap-anywhere">{step.item.displayTitle}</span>{" "}
              <span className="block text-xs text-gray-700">{added ? "Already in this trail" : step.item.siteName || typeLabels[item.type]}</span></span>
            <VisibilityBadge value={item.sharing} />
          </label></li>;
        })}
        {hasNextPage && <li><button type="button" className={secondaryButton} disabled={isFetchingNextPage} onClick={() => { void fetchNextPage(); }}>{isFetchingNextPage ? "Loading more..." : "Load more"}</button></li>}
      </ul>}
    <button type="submit" className={`${primaryButton} self-end`} disabled={!chosen.length}>{chosen.length ? `Add ${itemCount(chosen.length)}` : "Add items"}</button>
  </form>;
}
