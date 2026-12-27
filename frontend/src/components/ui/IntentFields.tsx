import { useId } from "react";
import { WHY_MAX, type IntentValue } from "../../lib/intents";
import IntentChips from "./IntentChips";
import { InfoHint } from "./InfoHint";

export default function IntentFields({ value, onChange, disabled }: { value: IntentValue; onChange: (value: IntentValue) => void; disabled?: boolean }) {
  const id = useId();
  return <div className="flex w-full min-w-0 flex-col gap-3 text-left text-black">
    <IntentChips label="What is this for? (optional)" value={value.intent} disabled={disabled}
      onChange={intent => onChange(intent ? { ...value, intent } : { intent: null, why: "" })} />
    {(value.intent || value.why) && <div>
      <div className="mb-1 flex items-center gap-2">
        <label htmlFor={id} className="text-sm">Why? (optional)</label>
        <InfoHint title="Why are you keeping this?">This helps Archive bring the item back at the right time. Example: 'for my portfolio redesign'.</InfoHint>
      </div>
      <input id={id} type="text" name="why" autoComplete="off" maxLength={WHY_MAX} value={value.why} disabled={disabled}
        aria-describedby={`${id}-count`} onChange={event => onChange({ ...value, why: event.target.value })}
        className="w-full rounded-md border border-gray-300 p-2" />
      <p id={`${id}-count`} className="mt-1 text-right text-sm">{value.why.length}/{WHY_MAX}</p>
    </div>}
  </div>;
}
