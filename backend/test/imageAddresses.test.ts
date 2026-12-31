import { expect, it } from "vitest";
import { decodeDataImage, IMAGE_MAX_BYTES, isDataImage, isGoogleImageLink, linkedImageType, looksLikeImageUrl, unwrapImageUrl } from "../src/shared/imageLinks.js";

const photo = "https://example.com/photo.jpg?w=1200&h=800";
const wrap = (path: string, param: string, value = photo) => `https://www.google.com${path}?${new URLSearchParams({ sa: "i", [param]: value, ved: "x" })}`;
it.each([
  ["imgres", wrap("/imgres", "imgurl")], ["url with url=", wrap("/url", "url")], ["url with q=", wrap("/url", "q")],
  ["another country", wrap("/imgres", "imgurl").replace("www.google.com", "images.google.co.uk")], ["encoded twice", wrap("/imgres", "imgurl", encodeURIComponent(photo))],
  ["wrapped twice", wrap("/url", "url", wrap("/imgres", "imgurl"))],
])("unwraps a Google link: %s", (_name, link) => expect(unwrapImageUrl(link)).toBe(photo));
it.each([
  photo, "https://www.google.com/search?q=cats", wrap("/imgres", "imgurl", "javascript:alert(1)"), wrap("/imgres", "imgurl", "https://user:pass@example.com/a.jpg"), wrap("/imgres", "imgurl", "not an address"),
  "https://google.com.evil.example/imgres?imgurl=https://example.com/a.jpg", "https://notgoogle.com/url?q=https://example.com/a.jpg", "https://www.google.com/constructor?imgurl=https://example.com/a.jpg", "a note",
])("leaves %s as it is", link => expect(unwrapImageUrl(link)).toBe(link));
it("guesses from an address what is worth checking", () => {
  for (const link of [photo, "https://example.com/A.PNG", wrap("/imgres", "imgurl", "https://example.com/image?id=1"), wrap("/url", "url")]) expect(looksLikeImageUrl(link)).toBe(true);
  for (const link of ["https://example.com/story", "https://example.com/logo.svg", "https://example.com/?file=a.jpg", wrap("/url", "url", "https://example.com/story"), "photo.jpg"]) expect(looksLikeImageUrl(link)).toBe(false);
  expect(isGoogleImageLink(wrap("/imgres", "imgurl"))).toBe(true); expect(isGoogleImageLink(wrap("/url", "url"))).toBe(false);
});
it("knows the supported types", () => {
  expect(["image/jpeg", "IMAGE/PNG", "image/jpg", "image/webp", "image/gif", "image/avif"].map(linkedImageType)).toEqual(["image/jpeg", "image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]);
  for (const type of ["image/svg+xml", "image/bmp", "image/tiff", "text/html", "constructor", ""]) expect(linkedImageType(type)).toBeUndefined();
});

const bytes = Uint8Array.from([0xff, 0xfb, 0xef, 1]), encoded = Buffer.from(bytes).toString("base64");
it.each([
  `data:image/png;base64,${encoded}`, `  DATA:image/PNG;charset=utf-8;BASE64,${encoded}\n`, `data:image/png;base64,${encodeURIComponent(encoded)}`, `data:image/png;base64,${encoded.slice(0, 4)}\n${encoded.slice(4)}`,
])("decodes %j", text => { expect(isDataImage(text)).toBe(true); expect(decodeDataImage(text)).toEqual({ type: "image/png", bytes }); });
it.each([
  ["data:image/svg+xml;base64,PHN2Zz4=", "svg"], ["data:image/svg+xml,%3Csvg%3E", "svg"], ["data:image/bmp;base64,Qk0=", "unsupported_image"],
  ["data:image/png,abc", "unreadable"], ["data:image/png;base64,", "unreadable"], ["data:image/png;base64,***", "unreadable"], ["data:image/png;base64,A", "unreadable"],
])("refuses %s", (text, problem) => expect(decodeDataImage(text)).toEqual({ problem }));
it("does not take a note or other data for an image", () => {
  for (const text of ["data:text/html,hi", "a data:image/png;base64,AAAA", "data:image/png;base64,AAAA is what I copied", "data:image/", ""]) expect(isDataImage(text)).toBe(false);
});
it("allows exactly 10 MB, and refuses more from the length alone", () => {
  const full = decodeDataImage(`data:image/png;base64,${Buffer.alloc(IMAGE_MAX_BYTES).toString("base64")}`);
  expect("bytes" in full && full.bytes.length).toBe(IMAGE_MAX_BYTES);
  // Not valid base64, so getting this answer shows that it was not decoded.
  expect(decodeDataImage(`data:image/png;base64,${"*".repeat(IMAGE_MAX_BYTES * 4 / 3 + 8)}`)).toEqual({ problem: "too_large" });
});
