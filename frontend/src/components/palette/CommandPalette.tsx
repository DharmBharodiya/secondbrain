import { useContext, useEffect, useState, type KeyboardEvent } from "react";
import { Command, defaultFilter } from "cmdk";
import { MessageCircleQuestion, NotebookPen } from "lucide-react";
import { AuthContext } from "../../Context/AuthContext";
import { useMarkOpened, usePaletteSearch, useRecentContent } from "../../hooks/useContentQueries";
import { isRateLimited, rateLimitedMessage } from "../../api/queryClient";
import { httpURL } from "../../features/content/providers/url";
import { isMac } from "../../lib/platform";
import { colorBuckets, readColorQuery } from "../../lib/colors";
import type { ContentItem, ContentPage } from "../../api/types";
import { CommandRow, ItemRow } from "./PaletteRows";
import { useCommands, type PaletteCommand, type PaletteHandlers } from "./useCommands";

const group = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold";
// Scores run from 0 to 1. Above this the letters are a real part of the name, not scattered through it.
const STRONG_MATCH = 0.5;
const SEARCH_MAX = 100;

type Row = { id: string; item: ContentItem } | (PaletteCommand & { item?: undefined });
const itemRow = (item: ContentItem): Row => ({ id: `item:${item._id}`, item });

export default function CommandPalette(props: PaletteHandlers & { initialText: string; close: (then?: () => void) => void }) {
  const { close, onOpenItem, onCapture, onAsk } = props;
  const { token } = useContext(AuthContext);
  const [input, setInput] = useState(props.initialText.slice(0, SEARCH_MAX));
  const [query, setQuery] = useState(input.trim());
  const typed = input.trim();
  const { commands, feedback } = useCommands(props);
  const { data: recent = [], isSuccess: recentLoaded } = useRecentContent(token ?? "");

  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed), 250);
    return () => clearTimeout(timer);
  }, [typed]);
  // "color:" finds items only, so actions, notes and questions do not apply to it.
  const byColor = readColorQuery(typed), coloring = !!byColor.color || byColor.unknown;
  const wanted = readColorQuery(query);
  const search = usePaletteSearch(token ?? "", wanted.unknown ? "" : wanted.words, wanted.color);
  // The last results stay on screen while the next ones load, or if the search fails.
  const [last, setLast] = useState<{ version: string; page: ContentPage }>();
  const version = `${search.dataUpdatedAt} ${query}`;
  if (search.data && last?.version !== version) setLast({ version, page: search.data.pages[0] });
  const change = (value: string) => {
    setInput(value);
    if (!value.trim()) { setQuery(""); setLast(undefined); }
  };

  const page = search.data?.pages[0] ?? last?.page;
  const items = (byColor.unknown ? [] : page?.contents ?? []).slice(0, 8);
  const settled = typed === query && !search.isFetching;
  const limited = isRateLimited(search.error);
  const found = settled && search.isSuccess;

  const matches = (coloring ? [] : commands).map(command => ({ command, score: defaultFilter(command.name, typed) })).filter(match => match.score > 0).sort((a, b) => b.score - a.score);
  const strong = matches.filter(match => match.score >= STRONG_MATCH).map(match => match.command);
  // Loosely matching actions stay reachable without getting ahead of the items.
  const weak = matches.filter(match => match.score < STRONG_MATCH).map(match => match.command);
  const saveNote: PaletteCommand = { id: "action:save-note", name: `Save "${typed}" as a note`, icon: NotebookPen, run: () => close(() => onCapture(typed)) };
  const ask: PaletteCommand = { id: "action:ask", name: `Ask Archive: ${typed}`, icon: MessageCircleQuestion, run: () => close(() => onAsk(typed)) };
  const groups: { heading: string; rows: Row[] }[] = (typed ? [
    { heading: "Actions", rows: strong }, { heading: "Items", rows: items.map(itemRow) },
    // Asking sends the text to an AI service, so a quick Enter while the first search is running must not choose it.
    { heading: "Ask", rows: !coloring && (items.length || (settled && !found)) ? [ask] : [] },
    { heading: "Other actions", rows: !coloring && found && !items.length ? [saveNote, ask, ...weak] : weak },
  ] : [{ heading: "Recent", rows: recent.map(itemRow) }, { heading: "Actions", rows: commands }]).filter(({ rows }) => rows.length);

  const ids = groups.flatMap(({ rows }) => rows.map(row => row.id));
  // New text or new results start again at the first row; otherwise the highlight stays where it was moved.
  const list = typed ? `${typed} ${last?.version}` : `recent ${recentLoaded}`;
  const [selection, setSelection] = useState({ list, id: "" });
  const selected = selection.list === list && ids.includes(selection.id) ? selection.id : ids[0] ?? "";

  const markOpened = useMarkOpened();
  const open = (item: ContentItem) => close(() => onOpenItem(item));
  // The library runs the selected row on Enter, so only the modified Enter is handled here.
  const openSource = (event: KeyboardEvent) => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
    const item = groups.flatMap(({ rows }) => rows).find(row => row.id === selected)?.item;
    const url = item && httpURL(item.link);
    if (!url) return; // Without a link this acts like Enter.
    event.preventDefault();
    window.open(url.href, "_blank", "noopener,noreferrer");
    if (token) markOpened.mutate({ token, contentId: item._id });
    close();
  };

  return <Command label="Search your archive or run an action" shouldFilter={false} vimBindings={false} className="flex min-h-0 flex-1 flex-col"
    value={selected} onValueChange={id => setSelection({ list, id })} onKeyDown={openSource}>
    <Command.Input autoFocus value={input} onValueChange={change} maxLength={SEARCH_MAX} placeholder="Search or run an action..."
      className="w-full border-b border-gray-400/40 bg-transparent py-4 pr-14 pl-4 text-base outline-none" />
    <div role="status" className="px-4 text-sm [&>p]:pt-3">
      {feedback && <p>{feedback.text}</p>}
      {byColor.unknown && <p>Type a color after "color:", such as {colorBuckets.join(", ")} or #ff7a00.</p>}
      {typed && limited && <p>{rateLimitedMessage}</p>}
      {typed && settled && search.isError && !limited && <p>Unable to search right now. Try again.</p>}
      {typed && !byColor.unknown && !limited && !items.length && (search.isFetching || typed !== query) && <p>Searching...</p>}
      {found && !byColor.unknown && !items.length && !strong.length && <p>Nothing found</p>}
      {typed && page?.mode === "lexical" && <p className="text-xs opacity-80">Word search only</p>}
    </div>
    <Command.List label="Results" className="min-h-0 flex-1 overflow-y-auto p-2">
      {groups.map(({ heading, rows }) => <Command.Group key={heading} heading={heading} className={group}>
        {rows.map(row => row.item ? <ItemRow key={row.id} id={row.id} item={row.item} onSelect={() => open(row.item)} /> : <CommandRow key={row.id} command={row} />)}
      </Command.Group>)}
    </Command.List>
    <p className="hidden gap-4 border-t border-gray-400/40 px-4 py-2 text-xs opacity-80 md:flex">
      <span>↑↓ Move</span><span>Enter Open</span><span>{isMac() ? "⌘" : "Ctrl"} Enter Open link in new tab</span><span>Esc Close</span>
    </p>
  </Command>;
}
