import { useState } from "react";
import { Command } from "cmdk";
import { FileText } from "lucide-react";
import { displayTitle, typeLabels } from "../../lib/content";
import { imageURL } from "../../features/content/imageURL";
import { httpURL } from "../../features/content/providers/url";
import type { ContentItem } from "../../api/types";
import type { PaletteCommand } from "./useCommands";

const row = "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2 data-[selected=true]:bg-orange-500/20";

function Thumbnail({ item }: { item: ContentItem }) {
  const [failed, setFailed] = useState(false);
  const url = httpURL(imageURL(item.imageUrl || item.meta?.thumbnailUrl || "", "grid"));
  return url && !failed
    ? <img src={url.href} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-10 shrink-0 rounded-md object-cover" onError={() => setFailed(true)} />
    : <span data-testid="thumbnail-fallback" className="flex size-10 shrink-0 items-center justify-center rounded-md bg-gray-500/20"><FileText size={18} aria-hidden="true" /></span>;
}
export function ItemRow({ id, item, onSelect }: { id: string; item: ContentItem; onSelect: () => void }) {
  return <Command.Item value={id} onSelect={onSelect} className={row}>
    <Thumbnail item={item} />
    <span className="min-w-0 flex-1">
      <span className="block truncate">{displayTitle(item)}</span>{" "}
      <span className="block truncate text-xs opacity-80">{item.meta?.siteName || typeLabels[item.type]}</span>
    </span>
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
