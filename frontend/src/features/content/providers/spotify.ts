import { providerURL } from "./url";
export { default as Preview } from "./views/SpotifyPreview";
export function match(url: string) { return !!providerURL(url, ["open.spotify.com"]); }
export function parse(value: string): string | null {
  const url = providerURL(value, ["open.spotify.com"]);
  const path = url?.pathname.replace(/^\/embed/, "");
  return path && /^\/(track|album|playlist|episode|show|artist)\/[a-zA-Z0-9]+\/?$/.test(path) ? `https://open.spotify.com/embed${path}` : null;
}
