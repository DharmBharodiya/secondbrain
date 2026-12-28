import { useContext, useState } from "react";
import { Command } from "cmdk";
import { AuthContext } from "../../Context/AuthContext";
import { useRecentContent } from "../../hooks/useContentQueries";
import { CommandRow, ItemRow } from "./PaletteRows";
import { useCommands, type PaletteHandlers } from "./useCommands";

const group = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold";

export default function CommandPalette(props: PaletteHandlers & { close: (then: () => void) => void }) {
  const { token } = useContext(AuthContext);
  const [input, setInput] = useState("");
  const { commands, feedback } = useCommands(props);
  const { data: recent = [] } = useRecentContent(token ?? "");

  return <Command label="Search your archive or run an action" shouldFilter={false} vimBindings={false} className="flex min-h-0 flex-1 flex-col">
    <Command.Input autoFocus value={input} onValueChange={setInput} maxLength={100} placeholder="Search or run an action..."
      className="w-full border-b border-gray-400/40 bg-transparent py-4 pr-14 pl-4 text-base outline-none" />
    <div role="status" className="px-4 text-sm">{feedback && <p className="pt-3">{feedback.text}</p>}</div>
    <Command.List label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
      {recent.length > 0 && <Command.Group heading="Recent" className={group}>
        {recent.map(item => <ItemRow key={item._id} id={`item:${item._id}`} item={item} onSelect={() => props.close(() => props.onOpenItem(item))} />)}
      </Command.Group>}
      <Command.Group heading="Actions" className={group}>{commands.map(command => <CommandRow key={command.id} command={command} />)}</Command.Group>
    </Command.List>
  </Command>;
}
