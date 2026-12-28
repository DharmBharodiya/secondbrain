import { createContext, useContext, useId, useMemo, useState, type ComponentProps } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import ArchivedBadge from "../ui/ArchivedBadge";
import Thumbnail from "../ui/Thumbnail";
import { typeLabels } from "../../lib/content";
import { httpURL } from "../../features/content/providers/url";
import type { ContentType } from "../../api/types";
import { NOT_FOUND_ANSWER, type AskCitation, type AskMessage } from "../../../../backend/src/shared/ask";
import rehypeMarkers from "./rehypeMarkers";

const Citations = createContext<{ citations: AskCitation[]; select: (citation: AskCitation) => void }>({ citations: [], select: () => {} });
const titleOf = ({ item }: AskCitation) => item?.displayTitle ?? "Deleted item";

function Chip(props: ComponentProps<"cite"> & { "data-n"?: number | string }) {
  const { citations, select } = useContext(Citations);
  const citation = citations.find(({ n }) => n === Number(props["data-n"]));
  return citation && <button type="button" aria-label={`Source ${citation.n}: ${titleOf(citation)}`} onClick={() => select(citation)}
    className="mx-0.5 inline-flex h-6 min-w-6 cursor-pointer items-center justify-center rounded-full bg-orange-700 px-1.5 align-baseline text-xs font-semibold text-white">{citation.n}</button>;
}
// The answer is untrusted: the only links that work are those of the items it cites.
function CitedLink({ href = "", children }: ComponentProps<"a">) {
  const { citations } = useContext(Citations);
  const url = httpURL(href)?.href;
  return url && citations.some(({ item }) => item && httpURL(item.link)?.href === url)
    ? <a href={url} target="_blank" rel="noopener noreferrer" className="underline">{children}</a> : <>{children}</>;
}
const components: Components = { cite: Chip, a: CitedLink };

function Card({ citation, highlighted, onSelect }: { citation: AskCitation; highlighted: boolean; onSelect: () => void }) {
  const { n, item, quote } = citation;
  const frame = `flex h-full w-60 items-start gap-2 rounded-lg border p-2 text-left ${highlighted ? "border-orange-600 ring-2 ring-orange-600" : "border-gray-400/50"}`;
  const body = <>
    <Thumbnail src={item?.thumbnail ?? ""} />
    <span className="min-w-0 flex-1">
      <span className="block truncate font-semibold">{n}. {titleOf(citation)}</span>{" "}
      {item && <span className="block truncate text-xs opacity-80">{item.siteName || typeLabels[item.type as ContentType] || "Saved item"}</span>}
      {item?.archived && <ArchivedBadge />}
      {item && quote && <span className="mt-1 line-clamp-3 text-xs italic">“{quote}”</span>}
    </span>
  </>;
  return item ? <button type="button" className={`${frame} cursor-pointer`} onClick={onSelect}>{body}</button> : <div className={`${frame} opacity-80`}>{body}</div>;
}

interface Props { message: AskMessage; question: string; onOpenItem: (id: string) => void; onSearch: (question: string) => void }
export default function AskAnswer({ message: { content, citations, confidence }, question, onOpenItem, onSearch }: Props) {
  const [highlighted, setHighlighted] = useState<number>();
  const id = useId();
  const select = (citation: AskCitation) => {
    setHighlighted(citation.n);
    document.getElementById(`${id}-${citation.n}`)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    if (citation.item) onOpenItem(citation.item.id);
  };
  const rehypePlugins = useMemo(() => [[rehypeMarkers, { numbers: citations.map(({ n }) => n) }] as [typeof rehypeMarkers, { numbers: number[] }]], [citations]);
  return <div className="min-w-0 text-sm">
    <div className="space-y-2 wrap-break-word [&_code]:rounded [&_code]:bg-gray-500/20 [&_code]:px-1 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-x-auto [&_ul]:list-disc [&_ul]:pl-5">
      <Citations value={{ citations, select }}>
        <ReactMarkdown skipHtml disallowedElements={["img"]} rehypePlugins={rehypePlugins} components={components}>{content}</ReactMarkdown>
      </Citations>
    </div>
    {confidence === "partial" && <p className="mt-2 text-xs opacity-80">Partly answered from your saves</p>}
    {content === NOT_FOUND_ANSWER && <button type="button" onClick={() => onSearch(question)}
      className="mt-2 cursor-pointer rounded-md border border-current px-3 py-2 font-semibold">Search instead</button>}
    {!!citations.length && <ul aria-label="Sources" className="mt-3 flex gap-2 overflow-x-auto p-1">
      {citations.map(citation => <li key={citation.n} id={`${id}-${citation.n}`} data-highlighted={citation.n === highlighted || undefined} className="shrink-0">
        <Card citation={citation} highlighted={citation.n === highlighted} onSelect={() => select(citation)} />
      </li>)}
    </ul>}
  </div>;
}
