import { useRef } from "react";
import { ApiError } from "../../api/client";
import type { EchoesState } from "../../hooks/useEchoes";
import Thumbnail from "../ui/Thumbnail";

interface Props { state: EchoesState; onOpenItem: (id: string) => Promise<void>; onEmptied?: () => void; className: string; cardClassName?: string }
export default function EchoList({ state: { echoes, notice, setNotice, dismiss }, onOpenItem, onEmptied, className, cardClassName = "" }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const open = async (id: string) => {
    setNotice("");
    try { await onOpenItem(id); }
    catch (error) { setNotice(error instanceof ApiError && error.status === 404 ? "This item has been deleted." : "Unable to open this item. Try again."); }
  };
  const remove = (id: string, index: number) => {
    // The pressed button is about to disappear, so keep the keyboard position nearby.
    const buttons = list.current?.querySelectorAll<HTMLElement>("[data-dismiss]");
    const next = buttons?.[index + 1] ?? buttons?.[index - 1];
    if (next) next.focus(); else onEmptied?.();
    dismiss(id);
  };
  return <>
    <ul ref={list} className={className}>
      {echoes.map(({ item, reason }, index) => <li key={item.id} className={`flex min-w-0 flex-col rounded-lg border border-gray-400/60 p-2 ${cardClassName}`}>
        <button type="button" className="flex min-h-11 w-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-left" onClick={() => { void open(item.id); }}>
          <Thumbnail key={item.thumbnail} src={item.thumbnail} />
          <span className="min-w-0"><span className="line-clamp-2 text-sm font-semibold wrap-anywhere">{item.displayTitle}</span>{" "}<span className="block text-xs wrap-anywhere">{reason}</span></span>
        </button>
        <button type="button" data-dismiss aria-label={`Not related: ${item.displayTitle}`} className="min-h-11 w-fit cursor-pointer px-1 text-xs underline md:min-h-8" onClick={() => remove(item.id, index)}>Not related</button>
      </li>)}
    </ul>
    {notice && <p role="alert" className="mt-2 text-sm">{notice}</p>}
  </>;
}
