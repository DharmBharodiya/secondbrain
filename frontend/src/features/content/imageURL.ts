import type { PreviewProps } from "./types";

export function imageURL(value: string, size: PreviewProps["size"]): string {
  if (size === "detail") return value;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.hostname !== "res.cloudinary.com") return value;
    const match = url.pathname.match(/^(\/[^/]+\/image\/upload\/)(.*)$/);
    if (!match) return value;
    const segments = match[2].split("/");
    // Keep existing transforms, then resize their output before the version/public ID.
    let offset = 0;
    while (offset < segments.length && /^(?:[a-z]{1,3}_[^,]+)(?:,[a-z]{1,3}_[^,]+)*$/.test(segments[offset])) offset++;
    segments.splice(offset, 0, "f_auto,q_auto,w_600");
    url.pathname = match[1] + segments.join("/");
    return url.href;
  } catch { return value; }
}
