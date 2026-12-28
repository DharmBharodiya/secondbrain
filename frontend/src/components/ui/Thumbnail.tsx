import { useState } from "react";
import { FileText } from "lucide-react";
import { imageURL } from "../../features/content/imageURL";
import { httpURL } from "../../features/content/providers/url";

export default function Thumbnail({ src, className = "size-10" }: { src: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const url = httpURL(imageURL(src, "grid"));
  return url && !failed
    ? <img src={url.href} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className={`${className} shrink-0 rounded-md object-cover`} onError={() => setFailed(true)} />
    : <span data-testid="thumbnail-fallback" className={`${className} flex shrink-0 items-center justify-center rounded-md bg-gray-500/20`}><FileText size={18} aria-hidden="true" /></span>;
}
