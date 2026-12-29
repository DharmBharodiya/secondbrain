import { useContext, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { TRAIL_TITLE_MAX } from "../../../../backend/src/shared/trails";
import { AuthContext } from "../../Context/AuthContext";
import { useCreateTrail, useTrails } from "../../hooks/useTrails";
import { formatContentDate } from "../../lib/dates";
import { itemCount } from "../../lib/trails";
import { Input } from "../ui/Fields";
import { field, primaryButton } from "./styles";
import VisibilityBadge from "./VisibilityBadge";

export default function TrailList({ focusHeading, onOpen, onBack }: { focusHeading: boolean; onOpen: (id: string) => void; onBack: () => void }) {
  const { token } = useContext(AuthContext);
  const { data: trails, isPending, isError, refetch } = useTrails(token ?? "");
  const create = useCreateTrail();
  const [naming, setNaming] = useState(false);
  const [title, setTitle] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focusHeading) heading.current?.focus(); }, [focusHeading]);

  const submit = async () => {
    if (!token || !title.trim() || create.isPending) return;
    try { onOpen((await create.mutateAsync({ token, title: title.trim() })).id); } catch { /* Shown below. */ }
  };
  return <section aria-labelledby="trails-heading" className="w-full max-w-3xl min-w-0 pb-24">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 id="trails-heading" ref={heading} tabIndex={-1} data-focus-fallback className="font-advercase text-xl">Trails</h2>
      <button type="button" className="min-h-11 cursor-pointer underline" onClick={onBack}>Back to library</button>
    </div>
    <p className="mb-4 text-sm">Put your saves in order, add your notes, and share the result with a link.</p>
    {naming ? <form className="mb-6 flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <Input label="Title of the new trail" autoFocus required maxLength={TRAIL_TITLE_MAX} placeholder="How I learned to make sourdough" className={`${field} min-w-0 flex-1 basis-60`} value={title} onChange={event => setTitle(event.target.value)} />
      <button type="submit" className={primaryButton} disabled={!title.trim() || create.isPending}>{create.isPending ? "Creating..." : "Create"}</button>
      <button type="button" className="min-h-11 cursor-pointer px-2 underline" onClick={() => { setNaming(false); heading.current?.focus(); }}>Cancel</button>
    </form> : <button type="button" className={`${primaryButton} mb-6 inline-flex items-center gap-1`} onClick={() => setNaming(true)}><Plus size={18} aria-hidden="true" />New trail</button>}
    {create.isError && <p role="alert" className="mb-3">Unable to create the trail. {create.error.message}</p>}
    {isError && !trails ? <div role="alert">Unable to load your trails. <button type="button" className="underline" onClick={() => { void refetch(); }}>Retry</button></div>
      : isPending ? <p role="status">Loading your trails...</p>
      : !trails?.length ? <p className="font-advercase text-xl">No trails yet</p>
      : <ul className="flex flex-col gap-3">{trails.map(trail => <li key={trail.id} className="rounded-2xl bg-white p-4 text-black">
        <h3><button type="button" className="min-h-11 w-full cursor-pointer text-left font-semibold underline-offset-4 wrap-anywhere hover:underline" onClick={() => onOpen(trail.id)}>{trail.title}</button></h3>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-700">
          <VisibilityBadge value={trail.visibility} /><span>{itemCount(trail.stepCount)}</span><span>Updated: {formatContentDate(trail.updatedAt)}</span>
        </p>
      </li>)}</ul>}
  </section>;
}
