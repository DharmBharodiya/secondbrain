import { useContext, useRef, useState } from "react";
import { AuthContext } from "../../Context/AuthContext";
import { useUpdateContent } from "../../hooks/useContentQueries";
import { intentChanges, type IntentValue } from "../../lib/intents";
import IntentFields from "../ui/IntentFields";
import IntentLabel from "../ui/IntentLabel";
import type { ContentItem } from "../../api/types";

export default function IntentEditor({ content }: { content: ContentItem }) {
  const { token } = useContext(AuthContext);
  const update = useUpdateContent();
  const [draft, setDraft] = useState<IntentValue | null>(null);
  const [error, setError] = useState("");
  const section = useRef<HTMLElement>(null);
  const close = () => {
    setDraft(null); setError("");
    // The edit button only exists again after this render.
    requestAnimationFrame(() => section.current?.querySelector<HTMLButtonElement>("[data-edit-intent]")?.focus());
  };
  const save = async () => {
    if (!token || !draft || update.isPending) return;
    const data = intentChanges(content, draft);
    if (!Object.keys(data).length) { close(); return; }
    setError("");
    try { await update.mutateAsync({ token, contentId: content._id, data }); close(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save."); }
  };
  return <section ref={section} aria-label="Why you saved this" className="mt-3">
    {draft ? <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <IntentFields value={draft} onChange={setDraft} disabled={update.isPending} />
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-2 flex gap-4">
        <button type="submit" disabled={update.isPending} className="min-h-11 rounded-md bg-orange-700 px-4 text-sm text-white">Save</button>
        <button type="button" disabled={update.isPending} className="min-h-11 text-sm underline" onClick={close}>Cancel</button>
      </div>
    </form> : <>
      {content.intent && <IntentLabel intent={content.intent} />}
      {content.why && <p className="mt-1 break-words">{content.why}</p>}
      <button type="button" data-edit-intent className="min-h-11 text-sm text-orange-700 underline"
        onClick={() => setDraft({ intent: content.intent ?? null, why: content.why ?? "" })}>{content.intent || content.why ? "Edit intent" : "Add intent"}</button>
    </>}
  </section>;
}
