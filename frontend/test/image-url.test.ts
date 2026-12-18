import { afterEach, expect, it } from "vitest";
import { createElement as h } from "react";
import { cleanup, render } from "@testing-library/react";
import { imageURL } from "../src/features/content/imageURL";
import ContentPreview from "../src/features/content/ContentPreview";
import type { ContentItem } from "../src/api/types";
const original = "https://res.cloudinary.com/archive/image/upload/v123/folder/photo.jpg";
afterEach(cleanup);
it("requests automatic format/quality and width 600 for Cloudinary grid images", () => {
  expect(imageURL(original, "grid")).toBe("https://res.cloudinary.com/archive/image/upload/f_auto,q_auto,w_600/v123/folder/photo.jpg");
  expect(imageURL(original, "board")).toBe(imageURL(original, "grid"));
});
it("preserves original detail URLs", () => { expect(imageURL(original, "detail")).toBe(original); });
it.each(["https://example.com/photo.jpg", "https://res.cloudinary.com.evil.example/image/upload/photo.jpg", "not a URL", "https://res.cloudinary.com/archive/video/upload/video.mp4"])("leaves unrelated URLs unchanged: %s", url => {
  expect(imageURL(url, "grid")).toBe(url);
});
it("applies the grid resize after existing transformations", () => {
  expect(imageURL(original.replace("/v123", "/c_fill,w_1200/v123"), "grid")).toContain("/c_fill,w_1200/f_auto,q_auto,w_600/v123/");
});
it.each(["grid", "detail", "board"] as const)("uses the correct URL and loading attributes in %s", size => {
  const item: ContentItem = { _id: "id", title: "Saved photo", type: "image", link: "", notes: "", tags: [], imageUrl: original, sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
  const { container } = render(h(ContentPreview, { item, size }));
  const img = container.querySelector("img")!;
  expect(img.getAttribute("src")).toBe(imageURL(original, size));
  expect(img.getAttribute("loading")).toBe(size === "detail" ? "eager" : "lazy");
  expect(img.getAttribute("decoding")).toBe("async");
});
