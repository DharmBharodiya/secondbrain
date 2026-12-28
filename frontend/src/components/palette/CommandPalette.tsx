import { useState } from "react";
import { Command } from "cmdk";

export default function CommandPalette() {
  const [input, setInput] = useState("");
  return <Command label="Search your archive or run an action" shouldFilter={false} vimBindings={false} className="flex min-h-0 flex-1 flex-col">
    <Command.Input autoFocus value={input} onValueChange={setInput} maxLength={100} placeholder="Search or run an action..."
      className="w-full border-b border-gray-400/40 bg-transparent py-4 pr-14 pl-4 text-base outline-none" />
    <Command.List label="Results" className="min-h-0 flex-1 overflow-y-auto p-2" />
  </Command>;
}
