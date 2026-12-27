import { useId } from "react";
import { intentDetails, intents, type Intent } from "../../lib/intents";

interface IntentChipsProps {
  label: string; hideLabel?: boolean; disabled?: boolean;
  value: Intent | null; onChange: (value: Intent | null) => void;
}
// Toggle buttons rather than radios, because a radio cannot be unselected.
export default function IntentChips({ label, hideLabel = false, disabled, value, onChange }: IntentChipsProps) {
  const id = useId();
  return <div role="group" aria-labelledby={id} className="min-w-0">
    <p id={id} className={hideLabel ? "sr-only" : "mb-2 text-sm"}>{label}</p>
    <div className="flex flex-wrap gap-2">
      {intents.map(intent => {
        const { label: name, Icon } = intentDetails[intent];
        const selected = value === intent;
        return <button key={intent} type="button" aria-pressed={selected} disabled={disabled} onClick={() => onChange(selected ? null : intent)}
          className={`inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm disabled:opacity-60 ${selected ? "border-orange-700 bg-orange-700 text-white" : "border-gray-400 bg-white text-black hover:border-orange-700"}`}>
          <Icon size={16} aria-hidden="true" />{name}
        </button>;
      })}
    </div>
  </div>;
}
