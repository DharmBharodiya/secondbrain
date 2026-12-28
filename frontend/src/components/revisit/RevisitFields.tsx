import { useId } from "react";
import { revisitSizes, type RevisitSettings } from "../../../../backend/src/shared/revisit";

type Choice = Pick<RevisitSettings, "revisitEnabled" | "revisitPerDay">;
export default function RevisitFields({ value, disabled, onChange }: { value: Choice; disabled?: boolean; onChange: (change: Partial<Choice>) => void }) {
  const id = useId();
  return <div className="my-4 min-w-0 rounded-xl border border-gray-400/40 p-4 text-sm">
    <div className="flex items-center gap-2">
      <input id={id} type="checkbox" name="revisitEnabled" className="h-5 w-5 shrink-0 accent-orange-600" aria-describedby={`${id}-help`}
        checked={value.revisitEnabled} disabled={disabled} onChange={event => onChange({ revisitEnabled: event.target.checked })} />
      <label htmlFor={id} className="font-semibold">Show a daily Revisit list</label>
    </div>
    <p id={`${id}-help`} className="mt-2">A few things you saved, brought back each day with the reason why.</p>
    <fieldset className="mt-3" disabled={disabled || !value.revisitEnabled} aria-describedby={`${id}-size`}>
      <legend className="font-semibold">Items per day</legend>
      <div className="flex gap-4">
        {revisitSizes.map(size => <label key={size} className="flex min-h-11 items-center gap-2">
          <input type="radio" name="revisitPerDay" className="h-5 w-5 accent-orange-600" value={size} checked={value.revisitPerDay === size} onChange={() => onChange({ revisitPerDay: size })} />{size}
        </label>)}
      </div>
    </fieldset>
    <p id={`${id}-size`}>A new number applies from your next list.</p>
  </div>;
}
