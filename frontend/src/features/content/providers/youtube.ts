import { providerURL } from "./url";
export { default as Preview } from "./views/YouTubePreview";
export function match(url: string) { return !!providerURL(url, ["youtube.com", "m.youtube.com", "youtu.be"]); }
export function parse(value: string): string | null {
  const url = providerURL(value, ["youtube.com", "m.youtube.com", "youtu.be"]);
  if (!url) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const id = url.hostname === "youtu.be" ? parts[0] : url.pathname === "/watch" ? url.searchParams.get("v") : ["embed", "shorts", "v", "live"].includes(parts[0]) ? parts[1] : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}
