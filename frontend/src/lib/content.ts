export { detectType, displayTitle } from "../../../backend/src/shared/urls";
export function captureUrl(value: string) {
  try { const url = new URL(value.trim()); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? value.trim() : ""; }
  catch { return ""; }
}
