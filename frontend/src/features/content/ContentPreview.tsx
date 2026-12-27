import * as youtube from "./providers/youtube";
import * as spotify from "./providers/spotify";
import * as twitter from "./providers/twitter";
import * as instagram from "./providers/instagram";
import * as pinterest from "./providers/pinterest";
import * as image from "./providers/image";
import * as quote from "./providers/quote";
import type { PreviewProps } from "./types";
import FallbackCard from "./FallbackCard";
import { displayTitle } from "../../lib/content";
const providers = { youtube, spotify, twitter, instagram, pinterest, image, quote };
export default function ContentPreview(props: PreviewProps) {
  const item = { ...props.item, title: displayTitle(props.item) };
  const pending = item.enrichment?.status === "pending";
  const provider = Object.hasOwn(providers, props.item.type) ? providers[props.item.type as keyof typeof providers] : undefined;
  const url = props.item.type === "image" ? props.item.imageUrl : props.item.link;
  if (!provider || provider.parse(url) === null) {
    if (pending) return <div className="w-full rounded-xl bg-slate-100 p-4 text-black" aria-busy="true">
      <div role="status" aria-label="Fetching preview" className="motion-safe:animate-pulse"><div className="mb-3 h-24 rounded-lg bg-slate-200" /><div className="mb-2 h-4 w-2/3 rounded bg-slate-200" /><span className="sr-only">Fetching preview...</span></div>
      <p className="font-advercase text-xl">{item.title}</p>
    </div>;
    return <FallbackCard key={`${item._id}:${item.meta?.thumbnailUrl}:${item.updatedAt}`} item={item} />;
  }
  const Preview = provider.Preview;
  // The wrapper stays in place so a playing embed is not remounted when enrichment finishes.
  return <div className={pending ? "flex w-full flex-col items-center" : "contents"} aria-busy={pending}>
    <Preview key={`${props.item._id}:${url}`} {...props} item={item} />
    {pending && <div role="status" aria-label="Fetching preview" className="mt-2 w-full px-3 pb-2 motion-safe:animate-pulse"><div className="h-4 w-2/3 rounded bg-slate-200" /></div>}
  </div>;
}
