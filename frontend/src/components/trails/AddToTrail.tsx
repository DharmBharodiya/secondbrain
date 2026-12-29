import { useContext, useId, useState } from "react";
import { TRAIL_TITLE_MAX } from "../../../../backend/src/shared/trails";
import type { ContentItem } from "../../api/types";
import { AuthContext } from "../../Context/AuthContext";
import { useAddToTrail, useTrails } from "../../hooks/useTrails";
import { itemCount } from "../../lib/trails";
import Modal from "../ui/Modal";
import { field, primaryButton, secondaryButton } from "./styles";

const NEW = "new";
function AddToTrailForm({ item, token }: { item: ContentItem; token: string }) {
  const { data: trails, isPending, isError, refetch } = useTrails(token);
  const add = useAddToTrail();
  const [choice, setChoice] = useState<string>();
  const [title, setTitle] = useState("");
  const id = useId();
  const selected = choice ?? trails?.[0]?.id ?? NEW;
  const ready = selected !== NEW || !!title.trim();

  if (isError && !trails) return <div role="alert">Unable to load your trails. <button type="button" className="underline" onClick={() => { void refetch(); }}>Retry</button></div>;
  if (isPending) return <p role="status">Loading your trails...</p>;
  return <form className="flex flex-col gap-4" onSubmit={event => {
    event.preventDefault();
    if (!ready || add.isPending) return;
    add.mutate({ token, item, target: selected === NEW ? { title: title.trim() } : { id: selected } }, { onSuccess: ({ trail }) => { setChoice(trail.id); setTitle(""); } });
  }}>
    <div>
      <label htmlFor={`${id}-trail`} className="mb-1 block text-sm font-semibold">Trail</label>
      <select id={`${id}-trail`} className={`${field} w-full`} value={selected} onChange={event => { setChoice(event.target.value); add.reset(); }}>
        {trails?.map(trail => <option key={trail.id} value={trail.id}>{trail.title} ({itemCount(trail.stepCount)})</option>)}
        <option value={NEW}>New trail...</option>
      </select>
    </div>
    {selected === NEW && <div>
      <label htmlFor={`${id}-title`} className="mb-1 block text-sm font-semibold">Title of the new trail</label>
      <input id={`${id}-title`} type="text" required maxLength={TRAIL_TITLE_MAX} className={`${field} w-full`} value={title} onChange={event => setTitle(event.target.value)} />
    </div>}
    <button type="submit" className={`${primaryButton} self-start`} disabled={!ready || add.isPending}>{add.isPending ? "Adding..." : "Add"}</button>
    <p role="status">{add.data && (add.data.added ? `Added to ${add.data.trail.title}.` : `This is already in ${add.data.trail.title}.`)}
      {add.data?.trail.visibility === "public" && item.sharing === "private" && " That trail is public, but this item is private, so visitors don't see it."}</p>
    {add.isError && <p role="alert" className="text-red-700">{add.error.message}</p>}
  </form>;
}

export default function AddToTrail({ item }: { item: ContentItem }) {
  const { token } = useContext(AuthContext);
  const [open, setOpen] = useState(false);
  return <Modal open={open} onOpenChange={setOpen} title="Add to trail"
    className="fixed left-1/2 top-1/2 z-[50001] max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-white p-6 text-black"
    trigger={<button type="button" className={`${secondaryButton} mt-3`} disabled={!token}>Add to trail</button>}>
    <h2 className="mb-4 pr-10 text-xl font-semibold wrap-anywhere">Add to trail</h2>
    <AddToTrailForm item={item} token={token ?? ""} />
  </Modal>;
}
