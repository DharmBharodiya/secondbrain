import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, act } from "@testing-library/react";
import * as youtube from "../src/features/content/providers/youtube";
import * as spotify from "../src/features/content/providers/spotify";
import * as twitter from "../src/features/content/providers/twitter";
import * as instagram from "../src/features/content/providers/instagram";
import * as pinterest from "../src/features/content/providers/pinterest";
import * as image from "../src/features/content/providers/image";
import * as quote from "../src/features/content/providers/quote";
import ContentPreview from "../src/features/content/ContentPreview";
import { loadScriptOnce } from "../src/features/content/loadScriptOnce";
import * as scriptLoader from "../src/features/content/loadScriptOnce";
import type { ContentItem } from "../src/api/types";
const item: ContentItem = { _id: "id", title: "Saved item", type: "pinterest", link: "https://www.pinterest.com/pin/123456/", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); delete window.twttr; });
it.each([
  [youtube, "https://youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
  [youtube, "https://www.youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
  [youtube, "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1", "dQw4w9WgXcQ"],
  [spotify, "https://open.spotify.com/track/abc123", "https://open.spotify.com/embed/track/abc123"],
  [twitter, "https://x.com/owner/status/12345", "https://twitter.com/owner/status/12345"],
  [twitter, "https://twitter.com/owner/status/12345?s=1", "https://twitter.com/owner/status/12345"],
  [instagram, "https://www.instagram.com/p/abc123/", "https://www.instagram.com/p/abc123/"],
  [pinterest, "https://www.pinterest.com/pin/123456/", "123456"],
  [image, "https://res.cloudinary.com/archive/image.png", "https://res.cloudinary.com/archive/image.png"],
  [quote, "", ""],
] as const)("matches and parses %s %s", (provider, url, parsed) => {
  expect(provider.match(url)).toBe(true); expect(provider.parse(url)).toBe(parsed);
});
it.each([youtube, spotify, twitter, instagram, pinterest, image])("rejects unsafe or unsupported provider URLs", provider => {
  expect(provider.parse("javascript:alert(1)")).toBeNull();
  expect(provider.match("javascript:alert(1)")).toBe(false);
});
it.each([youtube, spotify, twitter, instagram, pinterest])("rejects a provider domain spoof and a non-content path", provider => {
  expect(provider.parse("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ")).toBeNull();
  expect(provider.parse("https://example.com/")).toBeNull();
});
it.each(["grid", "detail", "board"] as const)("renders the same Pinterest item in %s", size => {
  const { container } = render(h(ContentPreview, { item, size }));
  expect(container.querySelector("iframe")?.src).toContain("embed.html?id=123456");
});
it.each(["unknown", "note", "article", "default", "youtube"])("renders a generic fallback for %s", type => {
  render(h(ContentPreview, { item: { ...item, type: type as ContentItem["type"], link: "https://example.com/resource" }, size: "grid" }));
  expect(screen.getByText("Saved item")).toBeTruthy(); expect(screen.getByText("example.com")).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("href")).toBe("https://example.com/resource");
});
it("loads a script once across concurrent callers and shows fallback on failure", async () => {
  const src = "https://platform.twitter.com/widgets.js";
  expect(loadScriptOnce(src)).toBe(loadScriptOnce(src));
  render(h(ContentPreview, { item: { ...item, type: "twitter", link: "https://x.com/owner/status/123" }, size: "grid" }));
  const scripts = document.querySelectorAll<HTMLScriptElement>(`script[src="${src}"]`);
  expect(scripts.length).toBe(1);
  await act(async () => scripts[0].dispatchEvent(new Event("error")));
  expect(screen.getByText("Saved item")).toBeTruthy();
});
it("falls back after eight seconds and clears component timers on unmount", async () => {
  vi.useFakeTimers();
  const view = render(h(ContentPreview, { item: { ...item, type: "instagram", link: "https://instagram.com/p/abc/" }, size: "grid" }));
  await act(async () => { vi.advanceTimersByTime(8000); });
  expect(screen.getByText("Saved item")).toBeTruthy();
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});
it("cancels the widget timeout when unmounted before the script loads", () => {
  vi.useFakeTimers();
  vi.spyOn(scriptLoader, "loadScriptOnce").mockReturnValue(new Promise(() => {}));
  const view = render(h(ContentPreview, { item: { ...item, type: "instagram", link: "https://instagram.com/p/abc/" }, size: "detail" }));
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});
it("cleans up the X scaling timer and resize listener on unmount", async () => {
  vi.useFakeTimers();
  vi.spyOn(scriptLoader, "loadScriptOnce").mockResolvedValue();
  window.twttr = { widgets: { load: vi.fn(container => { container?.appendChild(document.createElement("iframe")); }) } };
  const remove = vi.spyOn(window, "removeEventListener");
  const view = render(h(ContentPreview, { item: { ...item, type: "twitter", link: "https://x.com/owner/status/123" }, size: "grid" }));
  await act(async () => {});
  expect(window.twttr.widgets.load).toHaveBeenCalled();
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
  expect(remove).toHaveBeenCalledWith("resize", expect.any(Function));
});
