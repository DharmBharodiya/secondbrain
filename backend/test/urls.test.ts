import { expect, it } from "vitest";
import { canonicalizeUrl, detectType } from "../src/shared/urls.js";
it.each([
  ["HTTPS://Example.COM/a?utm_source=x&fbclid=y&gclid=z&si=a&igshid=b&ref=c&keep=yes#section", "https://example.com/a?keep=yes"],
  ["https://youtu.be/dQw4w9WgXc?si=tracking&t=30", "https://www.youtube.com/watch?t=30&v=dQw4w9WgXc"],
  ["https://www.youtube.com/shorts/dQw4w9WgXc?feature=share", "https://www.youtube.com/watch?feature=share&v=dQw4w9WgXc"],
  ["https://m.youtube.com/watch?v=dQw4w9WgXc&utm_medium=social", "https://www.youtube.com/watch?v=dQw4w9WgXc"],
  ["https://mobile.twitter.com/owner/status/123?ref=share", "https://x.com/owner/status/123"],
  ["https://www.x.com/owner/status/123#top", "https://x.com/owner/status/123"],
  ["https://example.com/path?b=2&a=1", "https://example.com/path?a=1&b=2"],
])("canonicalizes %s", (input, expected) => { expect(canonicalizeUrl(input)).toBe(expected); expect(canonicalizeUrl(expected)).toBe(expected); });
it.each([
  ["https://youtu.be/dQw4w9WgXc", "youtube"], ["https://youtube.com/shorts/id", "youtube"],
  ["https://twitter.com/owner/status/123", "twitter"], ["https://x.com/owner/status/123", "twitter"],
  ["https://www.instagram.com/reel/abc/?igshid=tracking", "instagram"], ["https://instagram.com/p/abc/", "instagram"],
  ["https://pinterest.com/pin/123", "pinterest"], ["https://pin.it/abc", "pinterest"],
  ["https://open.spotify.com/intl-en/track/abc?si=x", "spotify"], ["https://spotify.link/abc", "spotify"],
  ["https://example.com/story", "article"], ["https://youtube.com.evil.example/watch?v=id", "article"],
  ["not a URL", "default"], ["javascript:alert(1)", "default"],
])("detects %s as %s", (url, type) => expect(detectType(url)).toBe(type));
it.each(["javascript:alert(1)", "https://user:password@example.com", "not a URL"])("rejects unsafe canonical input %s", input => expect(() => canonicalizeUrl(input)).toThrow());
