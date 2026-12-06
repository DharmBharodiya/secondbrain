import { providerURL } from "./url";
export { default as Preview } from "./views/InstagramPreview";
export function match(url: string) { return !!providerURL(url, ["instagram.com"]); }
export function parse(value: string): string | null {
  const url = providerURL(value, ["instagram.com"]);
  const path = url?.pathname.match(/^\/(p|reel|tv)\/([\w-]+)\/?$/);
  return path ? `https://www.instagram.com/${path[1]}/${path[2]}/` : null;
}
