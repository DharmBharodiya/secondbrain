import { httpURL } from "./url";
export { default as Preview } from "./views/ImagePreview";
export function match(url: string) { return !!httpURL(url); }
export function parse(url: string): string | null { return httpURL(url)?.href ?? null; }
