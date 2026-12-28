import { Command } from "cmdk";
import { displayTitle, typeLabels } from "../../lib/content";
import ArchivedBadge from "../ui/ArchivedBadge";
import Thumbnail from "../ui/Thumbnail";
import type { ContentItem } from "../../api/types";
import type { PaletteCommand } from "./useCommands";

const row = "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 data-[selected=true]:bg-orange-500/20";

export function ItemRow({ id, item, onSelect }: { id: string; item: ContentItem; onSelect: () => void }) {
  return <Command.Item value={id} onSelect={onSelect} className={row}>
    <Thumbnail src={item.imageUrl || item.meta?.thumbnailUrl || ""} />
    <span className="min-w-0 flex-1">
      <span className="block truncate">{displayTitle(item)}</span>{" "}
      <span className="block truncate text-xs opacity-80">{item.meta?.siteName || typeLabels[item.type]}</span>
    </span>
    {item.archivedAt && <ArchivedBadge />}
    {!!item.matchReasons?.length && <span className="flex max-w-28 shrink-0 flex-wrap justify-end gap-1">
      <span className="sr-only">Matched:</span>
      {item.matchReasons.map(reason => <span key={reason} className="rounded-full bg-gray-500/20 px-2 py-0.5 text-xs">{reason}</span>)}
    </span>}
  </Command.Item>;
}
export function CommandRow({ command: { id, name, icon: Icon, count, run } }: { command: PaletteCommand }) {
  return <Command.Item value={id} onSelect={run} className={row}>
    <Icon size={18} aria-hidden="true" className="shrink-0" />
    <span className="min-w-0 flex-1 truncate">{name}</span>
    {!!count && <>{" "}<span aria-hidden="true" className="rounded-full bg-orange-700 px-2 py-0.5 text-xs text-white">{count > 99 ? "99+" : count}</span><span className="sr-only">{`(${count} new)`}</span></>}
  </Command.Item>;
}
