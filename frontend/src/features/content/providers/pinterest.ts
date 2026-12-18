import { providerURL } from "./url";
export { default as Preview } from "./views/PinterestPreview";
export function match(url: string) { return !!providerURL(url, ["pinterest.com"]); }
export function parse(value: string): string | null {
  return providerURL(value, ["pinterest.com"])?.pathname.match(/^\/pin\/(\d+)\/?$/)?.[1] ?? null;
}
