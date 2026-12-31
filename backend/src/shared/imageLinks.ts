// Which addresses and pasted data are images. Used by the API and the browser, so it has no Node or DOM dependencies.
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const linkedImageTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"] as const;
export type LinkedImageType = typeof linkedImageTypes[number];
/** The supported type a Content-Type or data: label stands for. SVG is left out on purpose: it is a document that can run scripts. */
export function linkedImageType(label: string): LinkedImageType | undefined {
  const type = label.trim().toLowerCase();
  return type === "image/jpg" ? "image/jpeg" : linkedImageTypes.find(known => known === type);
}

/** Why an image was not copied. Each completes the sentence "Saved as a link, because ...". */
export const imageProblems = {
  not_image: "the address does not lead to an image",
  svg: "SVG images can't be copied",
  unsupported_image: "only JPEG, PNG, WebP, GIF and AVIF images can be copied",
  mismatch: "the file is not a JPEG, PNG, WebP, GIF or AVIF image",
  too_large: "the image is larger than 10 MB",
  unreadable: "the pasted image is incomplete or damaged",
  blocked_url: "Archive is not allowed to open this address",
  redirect_limit: "the address redirects too many times",
  http_error: "the site did not let Archive copy the image",
  timeout: "the site took too long to answer",
  fetch_failed: "the site could not be reached",
  slow_down: "the site asked Archive to wait before trying again",
  not_stored: "the copy could not be stored",
} as const;
export type ImageProblem = keyof typeof imageProblems;

const googleHost = /^(?:www\.|images\.)?google\.(?:com?\.)?[a-z]{2,3}$/;
const wrapperParams: Record<string, string[]> = { "/imgres": ["imgurl"], "/url": ["imgurl", "url", "q"] };
function webUrl(value: string) {
  try { const url = new URL(value); return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : null; } catch { return null; }
}
function wrapped(url: URL) {
  if (!googleHost.test(url.hostname) || !Object.hasOwn(wrapperParams, url.pathname)) return null;
  for (const name of wrapperParams[url.pathname]!) {
    const value = url.searchParams.get(name);
    if (!value) continue;
    // Some copies of these links are encoded twice.
    let target = webUrl(value);
    if (!target) try { target = webUrl(decodeURIComponent(value)); } catch { /* Not an address. */ }
    if (target) return target;
  }
  return null;
}
/** The address inside a Google Images or Google redirect link. Any other address is returned as it is. */
export function unwrapImageUrl(input: string): string {
  let result = input, url = webUrl(input);
  for (let depth = 0; url && depth < 3; depth++) {
    url = wrapped(url);
    if (url) result = url.href;
  }
  return result;
}
export function isGoogleImageLink(input: string) {
  const url = webUrl(input);
  return !!url && url.pathname === "/imgres" && !!wrapped(url);
}
/** A guess from the address alone. It decides what is worth checking or explaining, never what is saved as an image. */
export function looksLikeImageUrl(input: string) {
  return isGoogleImageLink(input) || /\.(?:jpe?g|png|webp|gif|avif)$/i.test(webUrl(unwrapImageUrl(input))?.pathname ?? "");
}

/** Whether the whole text is one image as a data: address. A note that only starts with one contains spaces. */
export const isDataImage = (text: string) => /^\s*data:image\/[^,\s]{1,200},[^ ]*\s*$/i.test(text);
export type DataImage = { type: LinkedImageType; bytes: Uint8Array<ArrayBuffer> } | { problem: ImageProblem };
/** Decodes a data: address without fetching anything. The size is worked out from the text's length before it is decoded. */
export function decodeDataImage(text: string): DataImage {
  const header = /^\s*data:(image\/[a-z\d.+-]+)((?:;[^;,]*)*),/i.exec(text.slice(0, 1000));
  if (!header) return { problem: "unreadable" };
  if (header[1]!.toLowerCase().startsWith("image/svg")) return { problem: "svg" };
  const type = linkedImageType(header[1]!);
  if (!type) return { problem: "unsupported_image" };
  if (!/;\s*base64\s*$/i.test(header[2]!)) return { problem: "unreadable" };
  const encoded = text.slice(header[0].length).replace(/%(2B|2F|3D)/gi, part => decodeURIComponent(part)).replace(/\s+/g, "");
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  if (Math.floor((encoded.length - padding) * 3 / 4) > IMAGE_MAX_BYTES) return { problem: "too_large" };
  let decoded: string;
  try { decoded = atob(encoded); } catch { return { problem: "unreadable" }; }
  if (!decoded) return { problem: "unreadable" };
  const bytes = new Uint8Array(decoded.length);
  for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
  return { type, bytes };
}
