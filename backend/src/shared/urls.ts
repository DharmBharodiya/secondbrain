// Platform-only URL rules: no Node, database, network or UI dependencies.
// This module can also be consumed by a browser client.
export type DetectedType = "youtube" | "twitter" | "instagram" | "pinterest" | "spotify" | "article" | "default";
export function displayTitle(item: { title?: string | null; meta?: { title?: string | null }; link?: string | null; sourceUrl?: string | null }) {
  const title = item.title?.trim() || item.meta?.title?.trim();
  if (title) return title;
  try { return new URL(item.link || item.sourceUrl || "").hostname || "Untitled"; } catch { return "Untitled"; }
}
const hosts: Record<string, DetectedType> = {
  "youtube.com": "youtube", "www.youtube.com": "youtube", "m.youtube.com": "youtube", "youtu.be": "youtube", "www.youtu.be": "youtube", "www.youtube-nocookie.com": "youtube",
  "x.com": "twitter", "www.x.com": "twitter", "twitter.com": "twitter", "www.twitter.com": "twitter", "mobile.twitter.com": "twitter", "m.twitter.com": "twitter",
  "instagram.com": "instagram", "www.instagram.com": "instagram",
  "pinterest.com": "pinterest", "www.pinterest.com": "pinterest", "pin.it": "pinterest",
  "open.spotify.com": "spotify", "spotify.link": "spotify",
};
export function detectType(input: string): DetectedType {
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase();
    return /^https?:$/.test(url.protocol) ? Object.hasOwn(hosts, host) ? hosts[host]! : "article" : "default";
  } catch { return "default"; }
}
export function canonicalizeUrl(input: string) {
  let url: URL;
  try { url = new URL(input); } catch { throw new Error("Invalid link URL."); }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error("Invalid link URL.");
  url.hostname = url.hostname.toLowerCase();
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (/^utm_|^(fbclid|gclid|si|igshid|ref)$/i.test(key)) url.searchParams.delete(key);
  const type = detectType(url.href);
  if (type === "youtube") {
    const segments = url.pathname.split("/").filter(Boolean);
    const id = /(^|\.)youtu\.be$/.test(url.hostname) ? segments[0]
      : ["shorts", "embed", "live"].includes(segments[0] ?? "") ? segments[1] : url.searchParams.get("v");
    url.hostname = "www.youtube.com";
    url.protocol = "https:";
    if (id) { url.pathname = "/watch"; url.searchParams.set("v", id); }
  } else if (type === "twitter") { url.hostname = "x.com"; url.protocol = "https:"; }
  url.searchParams.sort();
  return url.href;
}
