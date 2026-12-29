import { lazy, Suspense, useContext, useEffect, useId, useRef, useState } from "react";
import { TRAIL_DESCRIPTION_MAX, TRAIL_STEPS_MAX, TRAIL_TITLE_MAX, type Trail } from "../../../../backend/src/shared/trails";
import { ApiError } from "../../api/client";
import { AuthContext } from "../../Context/AuthContext";
import { useDeleteTrail, useTrail, useTrailDraft } from "../../hooks/useTrails";
import { itemCount } from "../../lib/trails";
import Modal from "../ui/Modal";
import PublishPanel from "./PublishPanel";
import TrailSteps from "./TrailSteps";
import { field, primaryButton, secondaryButton } from "./styles";

const Markdown = lazy(() => import("../ui/Markdown"));
const AddItems = lazy(() => import("./AddItems"));

export default function TrailEditor({ id, onClose }: { id: string; onClose: () => void }) {
  const { token } = useContext(AuthContext);
  const { data, dataUpdatedAt, isError, error, refetch } = useTrail(token ?? "", id);
  // Editing starts from what the server has now. An older copy could undo changes made elsewhere.
  const [openedAt] = useState(() => Date.now());
  if (data && dataUpdatedAt >= openedAt) return <Editor trail={data} token={token ?? ""} onClose={onClose} />;
  return <section className="w-full max-w-3xl">
    <button type="button" className="mb-4 min-h-11 cursor-pointer underline" onClick={onClose}>Back to trails</button>
    {isError ? <div role="alert">{error instanceof ApiError && error.status === 404 ? "This trail has been deleted." : <>Unable to load this trail. <button type="button" className="underline" onClick={() => { void refetch(); }}>Retry</button></>}</div>
      : <p role="status">Loading trail...</p>}
  </section>;
}

function Editor({ trail, token, onClose }: { trail: Trail; token: string; onClose: () => void }) {
  const { store, draft, status, error, notice } = useTrailDraft(token, trail);
  const [preview, setPreview] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const remove = useDeleteTrail();
  const heading = useRef<HTMLHeadingElement>(null);
  const fieldId = useId();
  useEffect(() => { heading.current?.focus(); }, []);

  return <section aria-labelledby="trail-heading" className="flex w-full max-w-3xl min-w-0 flex-col gap-6 pb-24">
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className="min-h-11 cursor-pointer underline" onClick={onClose}>Back to trails</button>
        {status !== "failed" && <p data-testid="save-status" className="text-sm">{status === "saved" ? "All changes saved" : "Saving..."}</p>}
      </div>
      <h2 id="trail-heading" ref={heading} tabIndex={-1} data-focus-fallback className="font-advercase text-xl wrap-anywhere">{draft.title.trim() || trail.title}</h2>
      {status === "failed" && <p role="alert">Your last changes are not saved. {error} <button type="button" className="min-h-11 cursor-pointer underline" onClick={() => { void store.flush(); }}>Save again</button></p>}
      <p role="status">{notice}</p>
    </div>

    <div className="flex flex-col gap-4">
      <div>
        <label htmlFor={`${fieldId}-title`} className="mb-1 block text-sm font-semibold">Title</label>
        <input id={`${fieldId}-title`} type="text" maxLength={TRAIL_TITLE_MAX} className={`${field} w-full`} value={draft.title}
          aria-invalid={!draft.title.trim()} aria-describedby={draft.title.trim() ? undefined : `${fieldId}-title-error`}
          onChange={event => { const title = event.target.value; store.change(current => ({ ...current, title })); }} />
        {!draft.title.trim() && <p id={`${fieldId}-title-error`} className="mt-1 text-sm">A trail needs a title. Until you type one, it keeps “{trail.title}”.</p>}
      </div>
      <div>
        <div className="mb-1 flex items-end justify-between gap-2">
          <label htmlFor={`${fieldId}-description`} className="text-sm font-semibold">Description <span className="font-normal">(Markdown)</span></label>
          <button type="button" className={secondaryButton} onClick={() => setPreview(!preview)}>{preview ? "Edit" : "Preview"}</button>
        </div>
        {preview ? <div role="region" aria-label="Description preview" className="min-h-28 rounded-md border border-gray-500 p-3">
          {draft.description.trim() ? <Suspense fallback={<p role="status">Loading preview...</p>}><Markdown>{draft.description}</Markdown></Suspense> : <p>Nothing to preview</p>}
        </div> : <textarea id={`${fieldId}-description`} rows={4} maxLength={TRAIL_DESCRIPTION_MAX} className={`${field} w-full`} value={draft.description}
          onChange={event => { const description = event.target.value; store.change(current => ({ ...current, description })); }} />}
      </div>
    </div>

    <PublishPanel trail={trail} steps={draft.steps} token={token} save={() => store.flush()} />

    <section aria-labelledby="trail-steps-heading" className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 id="trail-steps-heading" className="font-semibold">Steps <span className="font-normal">({itemCount(draft.steps.length)})</span></h3>
        <button type="button" data-add-items className={primaryButton} disabled={draft.steps.length >= TRAIL_STEPS_MAX} onClick={() => setAdding(true)}>Add items</button>
      </div>
      {draft.steps.length >= TRAIL_STEPS_MAX && <p className="mb-3 text-sm">This trail is full. It can hold {TRAIL_STEPS_MAX} items.</p>}
      {!draft.steps.length && <p>Nothing here yet. Add items from your archive, then put them in order.</p>}
      <TrailSteps steps={draft.steps} onChange={update => store.change(current => ({ ...current, steps: update(current.steps) }))} />
    </section>

    <button type="button" className="min-h-11 w-fit cursor-pointer underline" onClick={() => setDeleting(true)}>Delete this trail</button>

    <Modal open={adding} onOpenChange={setAdding} title="Add items">
      <Suspense fallback={<p role="status">Loading...</p>}>
        <AddItems token={token} present={draft.steps.map(step => step.contentId)} onAdd={steps => {
          store.change(current => {
            const present = new Set(current.steps.map(step => step.contentId));
            return { ...current, steps: [...current.steps, ...steps.filter(step => !present.has(step.contentId))].slice(0, TRAIL_STEPS_MAX) };
          });
          setAdding(false);
        }} />
      </Suspense>
    </Modal>
    <Modal open={deleting} onOpenChange={setDeleting} title="Delete trail" className="fixed left-1/2 top-1/2 z-[50001] max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-white p-6 text-black">
      <h2 className="pr-10 text-xl font-semibold">Delete this trail?</h2>
      <p className="my-3">Its notes are deleted and its link stops working. The items stay in your archive.</p>
      {remove.isError && <p role="alert" className="mb-3 text-red-700">{remove.error.message}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={() => setDeleting(false)}>Cancel</button>
        <button type="button" disabled={remove.isPending} className="min-h-11 cursor-pointer rounded-md bg-red-700 px-4 text-sm text-white hover:bg-red-800 disabled:opacity-60"
          onClick={() => remove.mutate({ token, id: trail.id }, { onSuccess: onClose })}>{remove.isPending ? "Deleting..." : "Delete trail"}</button>
      </div>
    </Modal>
  </section>;
}
