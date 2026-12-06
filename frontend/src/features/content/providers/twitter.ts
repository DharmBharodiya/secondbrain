import { providerURL } from "./url";
export { default as Preview } from "./views/TwitterPreview";
export function match(url: string) { return !!providerURL(url, ["x.com", "twitter.com", "mobile.twitter.com"]); }
export function parse(value: string): string | null {
  const url = providerURL(value, ["x.com", "twitter.com", "mobile.twitter.com"]);
  const path = url?.pathname.match(/^\/([\w]+)\/status\/(\d+)/);
  return path ? `https://twitter.com/${path[1]}/status/${path[2]}` : null;
}
