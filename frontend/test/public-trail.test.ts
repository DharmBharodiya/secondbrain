import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import App from "../src/App";
// Loaded up front: a first import inside a test would count against its timeout.
import "../src/pages/PublicTrailPage";
import "../src/pages/Shareboard";
import "../src/components/ui/Markdown";
import { ApiError, request } from "../src/api/client";
import { createQueryClient } from "../src/api/queryClient";
import type { ContentItem, PublicTrail } from "../src/api/types";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));

const item = (id: string, values: Partial<ContentItem> = {}): ContentItem => ({ _id: id, title: id, type: "note", link: "", notes: "", tags: [], imageUrl: "", sharing: "public", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...values });
const trail: PublicTrail = {
  title: "How I learned to bake", description: "Seven saves, **one** loaf.\n\n# Big", username: "Baker",
  steps: [
    { item: item("Flour", { type: "article", link: "https://example.com/flour", meta: { siteName: "Example" } }), note: "Start *here* <script>alert(1)</script><img src=x onerror=alert(1)>" },
    { item: item("Less, but better", { type: "quote" }), note: "" },
  ],
};
let client: QueryClient;
beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null); client = createQueryClient(); vi.mocked(request).mockReset().mockResolvedValue({ trail }); });
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.restoreAllMocks(); });
const visit = (path: string) => render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, { initialEntries: [path] }, h(App)))));
const violations = async () => (await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id);

it("shows the title, description, owner and steps in order, without a session", async () => {
  visit("/t/some-slug"); expect(await screen.findByRole("heading", { level: 1, name: "How I learned to bake" })).toBeTruthy();
  expect(vi.mocked(request).mock.calls.map(([path, options]) => [path, options?.token])).toEqual([["/public/trails/some-slug", null]]);
  expect(screen.getByText("Baker")).toBeTruthy(); expect(screen.getByText("one").tagName).toBe("STRONG"); expect(screen.getByRole("heading", { name: "Big" }).tagName).toBe("H3");
  const steps = screen.getAllByRole("heading", { level: 2 }).map(heading => heading.closest("li")!); expect(steps).toHaveLength(2);
  expect(steps[0]!.textContent).toMatch(/^1Flour/); expect(steps[1]!.textContent).toMatch(/^2Less, but better/);
  // The preview, then the note as Markdown with its raw HTML gone.
  const link = within(steps[0]!).getByRole("link", { name: "Visit resource" }), note = within(steps[0]!).getByText("here"); expect(note.tagName).toBe("EM");
  expect(link.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); expect(document.querySelector("article script, article img[src='x']")).toBeNull();
  expect(screen.getByRole("link", { name: "Create your own archive" }).getAttribute("href")).toBe("/signup");
});
it("has no serious axe violations", async () => {
  visit("/t/some-slug"); await screen.findByRole("heading", { level: 1, name: "How I learned to bake" }); await screen.findByText("one"); expect(await violations()).toEqual([]);
});
it.each([
  [403, "trail_private", "This trail is private"], [404, "not_found", "Trail not found"],
])("explains a %s at once, without a retry", async (status, code, message) => {
  vi.mocked(request).mockRejectedValue(new ApiError(status, code, "x")); visit("/t/some-slug");
  expect(await screen.findByRole("heading", { level: 1, name: message })).toBeTruthy(); expect(request).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull(); expect(screen.getByRole("link", { name: "Create your own archive" })).toBeTruthy(); expect(await violations()).toEqual([]);
});
it("offers another try after other failures", async () => {
  vi.mocked(request).mockRejectedValueOnce(new ApiError(429, "rate_limited", "x")); visit("/t/some-slug");
  await userEvent.click(await screen.findByRole("button", { name: "Try again" })); expect(await screen.findByRole("heading", { name: "How I learned to bake" })).toBeTruthy();
});
it("takes the trail away when it is unpublished while open, but not when a refresh fails", async () => {
  visit("/t/some-slug"); await screen.findByRole("heading", { name: "How I learned to bake" });
  vi.mocked(request).mockRejectedValue(new ApiError(429, "rate_limited", "x")); await client.refetchQueries({ queryKey: ["publicTrail"] }); expect(screen.getByRole("heading", { name: "How I learned to bake" })).toBeTruthy();
  vi.mocked(request).mockRejectedValue(new ApiError(403, "trail_private", "x")); await client.refetchQueries({ queryKey: ["publicTrail"] });
  await waitFor(() => expect(screen.getByRole("heading", { name: "This trail is private" })).toBeTruthy()); expect(screen.queryByText("Baker")).toBeNull();
});
it("says when no step can be seen", async () => {
  vi.mocked(request).mockResolvedValue({ trail: { ...trail, steps: [] } }); visit("/t/some-slug"); expect(await screen.findByText("There is nothing to see in this trail right now.")).toBeTruthy();
});
it("lists public trails on the board, and no section without any", async () => {
  const board = { content: [], shareQuote: { username: "Baker" } };
  vi.mocked(request).mockResolvedValue({ ...board, trails: [{ title: "Bread", slug: "abc", stepCount: 1 }, { title: "Talks", slug: "def", stepCount: 4 }] }); visit("/brain/board");
  const section = within(await screen.findByRole("region", { name: "Trails" }));
  expect(section.getAllByRole("link").map(link => [link.textContent, link.getAttribute("href")])).toEqual([["Bread 1 item", "/t/abc"], ["Talks 4 items", "/t/def"]]); expect(await violations()).toEqual([]);
  // An API from before Trails sends no list.
  for (const response of [{ ...board, trails: [] }, board]) { cleanup(); client.clear(); vi.mocked(request).mockResolvedValue(response); visit("/brain/board"); await screen.findByText("Baker's Shared Archive"); expect(screen.queryByRole("region", { name: "Trails" })).toBeNull(); }
});
