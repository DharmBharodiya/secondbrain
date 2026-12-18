import { useContext, useId } from "react";
import { AuthContext } from "../../Context/AuthContext";
import { InfoHint } from "./InfoHint";

const taglinePlaceholder = "e.g. Things I'm learning about photography";

export function BoardTaglineHelp() {
  return <InfoHint title="Board tagline">
    This is a short line that appears under your board's title when you share it, like a bio. Anyone with your board link can see it. Example: "Things I'm learning about photography." Never put a password or private information here.
  </InfoHint>;
}

export function BoardTaglineField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  const { theme } = useContext(AuthContext);
  return <fieldset className="my-4 min-w-0 rounded-xl border border-gray-400/40 p-4">
    <div className="mb-2 flex items-center gap-2">
      <label htmlFor={id} className="text-sm font-semibold">Board tagline (optional)</label>
      <BoardTaglineHelp />
    </div>
    <input id={id} type="text" name="sharedQuote" autoComplete="off" maxLength={120}
      placeholder={taglinePlaceholder} value={value} onChange={event => onChange(event.target.value)}
      aria-describedby={`${id}-help ${id}-count`}
      className={`w-full rounded-md border border-gray-400 p-2 text-sm ${theme === "dark" ? "bg-neutral-900 text-white" : "bg-white text-gray-900"}`} />
    <p id={`${id}-help`} className="mt-2 text-sm">Shown publicly on your shared board.</p>
    <p id={`${id}-count`} className="mt-1 text-right text-sm">{value.length}/120</p>
  </fieldset>;
}
