export function httpURL(value: string): URL | null {
  try { const url = new URL(value); return ["http:", "https:"].includes(url.protocol) ? url : null; }
  catch { return null; }
}
export function providerURL(value: string, domains: string[]): URL | null {
  const url = httpURL(value);
  return url && domains.includes(url.hostname.replace(/^www\./, "")) ? url : null;
}
