import type { PreviewProps } from "./types";
import { httpURL } from "./providers/url";
import { useState } from "react";
import { displayTitle } from "../../lib/content";
export default function FallbackCard({ item }: Pick<PreviewProps, "item">) {
  const url = httpURL(item.link);
  const thumbnail = httpURL(item.meta?.thumbnailUrl ?? "");
  const [imageFailed, setImageFailed] = useState(false);
  return <div className="w-full rounded-xl bg-slate-100 text-black p-4 break-words">
    {thumbnail && !imageFailed && <img src={thumbnail.href} alt={displayTitle(item)} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="mb-3 max-h-48 w-full rounded-lg object-cover" onError={() => setImageFailed(true)} />}
    <p className="font-advercase text-xl">{displayTitle(item)}</p>
    {item.meta?.description && <p className="mt-2 line-clamp-2 text-sm">{item.meta.description}</p>}
    {item.notes && <p className="whitespace-pre-wrap">{item.notes}</p>}
    {url && <><p className="text-sm text-slate-600">{item.meta?.siteName || url.hostname}</p><a className="underline text-orange-700" href={url.href} target="_blank" rel="noopener noreferrer">Visit resource</a></>}
  </div>;
}
