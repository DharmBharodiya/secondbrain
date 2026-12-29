import { useId, useState } from "react";
import type { Trail, TrailStep, TrailVisibility } from "../../../../backend/src/shared/trails";
import { useSetTrailVisibility } from "../../hooks/useTrails";
import { itemCount, trailUrl } from "../../lib/trails";
import Modal from "../ui/Modal";
import { primaryButton, secondaryButton } from "./styles";

const verb = (count: number) => count === 1 ? "is" : "are";
/** `save` stores the editor's latest changes first, so that what is published is what is on screen. */
export default function PublishPanel({ trail, steps, token, save }: { trail: Trail; steps: TrailStep[]; token: string; save: () => Promise<boolean> }) {
  const visibility = useSetTrailVisibility();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const id = useId();
  const published = trail.visibility === "public", url = trailUrl(trail.slug);
  const hidden = steps.filter(step => step.sharing === "private");

  const apply = async (value: TrailVisibility, makePublic?: string[]) => {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      if (!await save()) { setError("Your last changes could not be saved, so nothing was published."); return; }
      await visibility.mutateAsync({ token, id: trail.id, visibility: value, makePublic });
      setMessage(value === "private" ? "This trail is private again." : published ? "All items are public now." : "Published.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to change who can see this trail."); }
    finally { setBusy(false); setConfirming(false); }
  };
  const copy = async () => {
    setError(""); setMessage("");
    try { await navigator.clipboard.writeText(url); setMessage("Link copied."); }
    catch { setError("Unable to copy the link. Select it and copy it yourself."); }
  };

  return <section aria-labelledby={`${id}-heading`} className="min-w-0 rounded-2xl border border-gray-500 p-4">
    <h3 id={`${id}-heading`} className="mb-2 font-semibold">Publish</h3>
    <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2">
      <input type="checkbox" className="size-5 shrink-0 accent-orange-600" checked={published} disabled={busy || (!published && !steps.length)}
        onChange={() => { if (!published && hidden.length) setConfirming(true); else void apply(published ? "private" : "public"); }} />
      Anyone with the link can see this trail
    </label>
    {!published && !steps.length && <p className="text-sm">Add an item before you publish.</p>}
    {published && <div className="mt-2 flex min-w-0 flex-wrap items-center gap-3">
      <a href={url} target="_blank" rel="noopener noreferrer" className="min-w-0 text-accent-ink underline wrap-anywhere">{url}</a>
      <button type="button" className={secondaryButton} onClick={() => { void copy(); }}>Copy link</button>
    </div>}
    {hidden.length > 0 && <div className="mt-3 flex flex-wrap items-center gap-3">
      <p className="text-sm">{itemCount(hidden.length)} {verb(hidden.length)} private. {published ? `Visitors don't see ${hidden.length === 1 ? "it" : "them"}.` : "A trail can be published only when all its items are public."}</p>
      <button type="button" className={secondaryButton} disabled={busy} onClick={() => setConfirming(true)}>Make {hidden.length === 1 ? "it" : "them"} public</button>
    </div>}
    <p role="status" className="mt-2 text-sm">{message}</p>
    {error && <p role="alert" className="mt-2 text-sm">{error}</p>}
    <Modal open={confirming} onOpenChange={setConfirming} title="Make items public" className="fixed left-1/2 top-1/2 z-[50001] max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl bg-white p-6 text-black">
      <h2 className="pr-10 text-xl font-semibold">Make {itemCount(hidden.length)} public?</h2>
      <p className="my-3">Anyone with the trail's link will see {hidden.length === 1 ? "this item" : "these items"}, including what you wrote in {hidden.length === 1 ? "its" : "their"} notes. {hidden.length === 1 ? "It" : "They"} will also be on your public board while that is shared.</p>
      <ul aria-label="Items to make public" className="mb-4 list-disc pl-5">{hidden.map(({ contentId, item }) => <li key={contentId} className="wrap-anywhere">{item.displayTitle}</li>)}</ul>
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className={secondaryButton} onClick={() => setConfirming(false)}>Cancel</button>
        <button type="button" className={primaryButton} disabled={busy} onClick={() => { void apply("public", hidden.map(step => step.contentId)); }}>{published ? "Make public" : "Make public and publish"}</button>
      </div>
    </Modal>
  </section>;
}
