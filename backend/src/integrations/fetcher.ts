import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent } from "undici";
import { RetryLaterError } from "../jobs/retryLater.js";
import { IMAGE_MAX_BYTES } from "../shared/imageLinks.js";

export class FetchError extends Error {
  constructor(public readonly code: string, message: string) { super(message); this.name = "FetchError"; }
}
const reject = () => new FetchError("blocked_url", "URL is not allowed for enrichment.");
function publicAddress(address: string) {
  try { return ipaddr.parse(address).range() === "unicast"; } catch { return false; }
}
// Politeness state is per process: one request at a time per hostname, and none during a cooldown.
const inFlight = new Set<string>();
const cooldowns = new Map<string, number>();
const busyDelayMs = 5000;
function claimHost(host: string) {
  const remaining = (cooldowns.get(host) ?? 0) - Date.now();
  if (remaining > 0) throw new RetryLaterError(remaining, false);
  if (inFlight.has(host)) throw new RetryLaterError(busyDelayMs, false);
  inFlight.add(host);
}
// For requests a person is waiting for. It stops by itself at the caller's deadline, so a host is never claimed after that.
async function claimHostWhenFree(host: string, signal: AbortSignal) {
  while (inFlight.has(host)) {
    await new Promise(resolve => { setTimeout(resolve, 100); });
    if (signal.aborted) throw new FetchError("timeout", "Enrichment request timed out.");
  }
  claimHost(host);
}
function backOff(host: string, retryAfter: string | null) {
  const now = Date.now();
  const requested = /^\d+$/.test(retryAfter ?? "") ? Number(retryAfter) * 1000 : Date.parse(retryAfter ?? "") - now;
  const delay = Number.isNaN(requested) ? 5 * 60000 : Math.min(24 * 3600000, Math.max(30000, requested));
  for (const [key, until] of cooldowns) if (until <= now) cooldowns.delete(key);
  cooldowns.set(host, now + delay);
  return new RetryLaterError(delay, true);
}
interface Allowed {
  accept: string; type: (contentType: string) => boolean; maxBytes: number;
  /** Waits for another request to the same host to finish, instead of failing at once. */
  wait?: boolean;
  /** Asks what is at the address without reading it all: only the headers, or only the first maxBytes. */
  probe?: "head" | "range";
}
const documents: Allowed = { accept: "text/html, application/json", type: value => ["text/html", "application/json"].includes(value), maxBytes: 2 * 1024 * 1024 };
// For the extract-colors job. See modules/colors/job.ts.
const images: Allowed = { accept: "image/avif, image/webp, image/png, image/jpeg, image/gif", type: value => value.startsWith("image/"), maxBytes: 5 * 1024 * 1024 };
export async function safeFetch(input: string) {
  const { url, contentType, body } = await fetchPublic(input, documents);
  return { url, contentType, text: body.toString("utf8") };
}
export const safeFetchImage = (input: string) => fetchPublic(input, images);
/** Reads an image the user saved by its address. See modules/images/link.ts. */
export const safeFetchLinkedImage = (input: string, wait: boolean) => fetchPublic(input, { ...images, maxBytes: IMAGE_MAX_BYTES, wait });
/** The type and size the server reports, from a HEAD request, or from the start of the file if HEAD is refused or says nothing. */
export async function safeProbe(input: string, wait: boolean) {
  const anything = { accept: `${images.accept}, */*;q=0.1`, type: () => true, maxBytes: 4096, wait };
  try {
    const { contentType, size } = await fetchPublic(input, { ...anything, probe: "head" });
    if (contentType) return { contentType, size };
  } catch (error) { if (!(error instanceof FetchError && error.code === "http_error")) throw error; }
  const { contentType, size } = await fetchPublic(input, { ...anything, probe: "range" });
  return { contentType, size };
}
function reportedSize(headers: Headers) {
  const total = /\/(\d+)$/.exec(headers.get("content-range") ?? "")?.[1] ?? headers.get("content-length");
  return total && /^\d+$/.test(total) ? Number(total) : null;
}

async function fetchPublic(input: string, allowed: Allowed): Promise<{ url: string; body: Buffer; contentType: string; size: number | null }> {
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 5000);
  const aborted = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener("abort", () => reject(new FetchError("timeout", "Enrichment request timed out.")), { once: true });
  });
  // Every async phase, including DNS and body reads, shares the same deadline.
  const bounded = <T>(promise: Promise<T>) => Promise.race([promise, aborted]);
  let url: URL;
  try { url = new URL(input); } catch { clearTimeout(deadline); throw reject(); }
  try {
    for (let hop = 0; ; hop++) {
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || (url.port && !["80", "443"].includes(url.port))) throw reject();
      const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
      if (host === "localhost" || host.endsWith(".localhost")) throw reject();
      if (allowed.wait) await claimHostWhenFree(host, controller.signal); else claimHost(host);
      try {
        const addresses = isIP(host) ? [{ address: host, family: isIP(host) }]
          : await bounded(lookup(host, { all: true, verbatim: true }));
        if (!addresses.length || addresses.some(item => !publicAddress(item.address))) throw reject();
        const pinned = addresses[0]!;
        // Keep the original URL/Host/TLS server name. Only the socket's lookup is replaced.
        const dispatcher = new Agent({ connect: { lookup: (_host, options, callback) => {
          if (options.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
          else callback(null, pinned.address, pinned.family);
        } } });
        try {
          const response = await bounded(fetch(url.href, {
            redirect: "manual", signal: controller.signal, dispatcher, ...(allowed.probe === "head" ? { method: "HEAD" } : {}),
            headers: { "User-Agent": "ArchiveBot/1.0 (+https://secondbrain-mocha.vercel.app)", Accept: allowed.accept,
              ...(allowed.probe === "range" ? { Range: `bytes=0-${allowed.maxBytes - 1}` } : {}) },
          } as RequestInit & { dispatcher: Agent }));
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            void response.body?.cancel().catch(() => {});
            if (hop >= 3) throw new FetchError("redirect_limit", "Too many enrichment redirects.");
            const location = response.headers.get("location");
            if (!location) throw reject();
            url = new URL(location, url);
            continue;
          }
          if (response.status === 429 || response.status === 503) {
            void response.body?.cancel().catch(() => {}); throw backOff(host, response.headers.get("retry-after"));
          }
          if (!response.ok) { void response.body?.cancel().catch(() => {}); throw new FetchError("http_error", "Enrichment provider request failed."); }
          const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
          if (!allowed.type(contentType)) {
            void response.body?.cancel().catch(() => {}); throw new FetchError("content_type", "Unsupported enrichment content type.");
          }
          const limit = allowed.maxBytes, size = reportedSize(response.headers);
          if (allowed.probe === "head") { void response.body?.cancel().catch(() => {}); return { url: url.href, contentType, body: Buffer.alloc(0), size }; }
          if (!allowed.probe && Number(response.headers.get("content-length")) > limit) {
            void response.body?.cancel().catch(() => {}); throw new FetchError("too_large", "Enrichment response is too large.");
          }
          const reader = response.body?.getReader();
          const chunks: Uint8Array[] = [];
          let bytes = 0;
          try {
            if (reader) while (true) {
              const part = await bounded(reader.read());
              if (part.done) break;
              bytes += part.value.byteLength;
              // A server may ignore the range and send everything.
              if (allowed.probe && bytes >= limit) break;
              if (bytes > limit) { controller.abort(); throw new FetchError("too_large", "Enrichment response is too large."); }
              chunks.push(part.value);
            }
          } finally {
            // A hostile stream may never settle its cancel promise; cleanup must not extend the deadline.
            if (reader) { void reader.cancel().catch(() => {}); reader.releaseLock(); }
          }
          return { url: url.href, contentType, body: Buffer.concat(chunks), size };
        } finally { await dispatcher.destroy(); }
      } finally { inFlight.delete(host); }
    }
  } catch (error) {
    if (error instanceof FetchError || error instanceof RetryLaterError) throw error;
    throw new FetchError("fetch_failed", "Unable to fetch enrichment metadata.");
  } finally { clearTimeout(deadline); }
}
