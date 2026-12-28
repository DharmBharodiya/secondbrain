import { useId } from "react";
import { InfoHint } from "./InfoHint";

export function AiFeaturesHelp() {
  return <InfoHint title="AI features" label="What do AI features send?">
    Search by meaning and Ask Archive send your saved text (titles, notes, tags, page descriptions) and your questions to Google's Gemini API. We use Gemini's free tier, so Google may use this content to improve its products. Turn this off to keep your saves out of AI features; normal search still works.
  </InfoHint>;
}

export function AiFeaturesField({ checked, onChange, disabled, optional }: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; optional?: boolean }) {
  const id = useId();
  return <div className="my-4 min-w-0 rounded-xl border border-gray-400/40 p-4 text-sm">
    <div className="flex items-center gap-2">
      <input id={id} type="checkbox" name="aiFeaturesEnabled" className="h-5 w-5 shrink-0 accent-orange-600"
        checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} aria-describedby={`${id}-help`} />
      <label htmlFor={id} className="font-semibold">Use AI features{optional && " (optional)"}</label>
      <AiFeaturesHelp />
    </div>
    <p id={`${id}-help`} className="mt-2">Sends your saved text and questions to Google Gemini, which may use them to improve Google's products.{optional && " You can change this later in Settings."}</p>
  </div>;
}
