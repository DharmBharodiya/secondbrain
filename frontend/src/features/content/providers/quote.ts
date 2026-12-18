export { default as Preview } from "./views/QuotePreview";
export function match(url: string) { return typeof url === "string"; }
export function parse(url: string): string { return url; }
