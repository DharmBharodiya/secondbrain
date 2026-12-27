export { detectType, displayTitle } from "../../../backend/src/shared/urls";
// A capture is a link only when it is one whole URL; URL() would silently absorb inner whitespace.
export function captureUrl(value: string) {
  const text = value.trim();
  if (/\s/.test(text)) return "";
  try { const url = new URL(text); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? text : ""; }
  catch { return ""; }
}
