import type { PreviewProps } from "./types";
import { httpURL } from "./providers/url";
export default function FallbackCard({ item }: Pick<PreviewProps, "item">) {
  const url = httpURL(item.link);
  return <div className="w-full rounded-xl bg-slate-100 text-black p-4 break-words">
    <p className="font-advercase text-xl">{item.title}</p>
    {item.notes && <p className="whitespace-pre-wrap">{item.notes}</p>}
    {url && <><p className="text-sm text-slate-600">{url.hostname}</p><a className="underline text-orange-700" href={url.href} target="_blank" rel="noopener noreferrer">Visit resource</a></>}
  </div>;
}
