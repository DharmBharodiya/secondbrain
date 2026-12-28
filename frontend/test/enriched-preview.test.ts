import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, useContext } from "react";
import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ContentPreview from "../src/features/content/ContentPreview";
import ContentCard from "../src/components/Dashboard/ContentCard";
import EditContent from "../src/components/EditContent";
import { AuthContext } from "../src/Context/AuthContext";
import { AuthProvider } from "../src/Context/AuthProvider";
import { MemoryRouter } from "react-router";
import userEvent from "@testing-library/user-event";
import { displayTitle } from "../src/lib/content";
import { createEnrichmentInterval } from "../src/api/enrichmentPolling";
import { useFetchUserContent } from "../src/hooks/useContentQueries";
import { request } from "../src/api/client";
import type { ContentItem } from "../src/api/types";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
const item: ContentItem = { _id: "id", title: "", type: "article", link: "https://example.com/story", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01", meta: { title: "Fetched title", description: "Fetched description", siteName: "Example site", thumbnailUrl: "https://images.example/thumb.jpg" }, enrichment: { status: "done" } };
let client: QueryClient;
beforeEach(() => { client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); });
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.useRealTimers(); vi.clearAllMocks(); });
it("shows a pending skeleton while retaining a useful display title", () => {
  render(h(ContentPreview, { item: { ...item, enrichment: { status: "pending" } }, size: "grid" }));
  expect(screen.getByRole("status", { name: "Fetching preview" })).toBeTruthy();
  expect(screen.getByText("Fetched title")).toBeTruthy();
});
it("shows fetched website metadata and falls back if its lazy thumbnail fails", () => {
  render(h(ContentPreview, { item, size: "grid" }));
  const image = screen.getByRole("img", { name: "Fetched title" });
  expect(image.getAttribute("loading")).toBe("lazy");
  expect(screen.getByText("Example site")).toBeTruthy(); expect(screen.getByText("Fetched description")).toBeTruthy();
  fireEvent.error(image); expect(screen.queryByRole("img")).toBeNull(); expect(screen.getByRole("link")).toBeTruthy();
});
it.each(["constructor", "toString"])("treats unknown type %s as a generic link", type => {
  render(h(ContentPreview, { item: { ...item, type: type as ContentItem["type"] }, size: "grid" }));
  expect(screen.getByText("Fetched title")).toBeTruthy();
});
it.each([[{ title: "Mine", meta: { title: "Fetched" } }, "Mine"], [{ title: "", meta: { title: "Fetched" } }, "Fetched"], [{ link: "https://example.com/story" }, "example.com"], [{}, "Untitled"]])("uses the shared display title", (value, title) => expect(displayTitle(value)).toBe(title));
it("polling stops at 60 seconds and resets only after pending clears", () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  const interval = createEnrichmentInterval<ContentItem[]>(data => data ?? []);
  const pending = { state: { data: [{ ...item, enrichment: { status: "pending" as const } }] } };
  expect(createEnrichmentInterval<ContentItem[]>(data => data ?? [], false)(pending)).toBe(false);
  expect(interval(pending)).toBe(3000); vi.setSystemTime(60000); expect(interval(pending)).toBe(false);
  expect(interval({ state: { data: [item] } })).toBe(false); expect(interval(pending)).toBe(3000);
});
it("gives each pending item its own 60 second window", () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  const interval = createEnrichmentInterval<ContentItem[]>(data => data ?? []);
  const state = (...ids: string[]) => ({ state: { data: ids.map(_id => ({ ...item, _id, enrichment: { status: "pending" as const } })) } });
  expect(interval(state("stuck"))).toBe(3000);
  vi.setSystemTime(61000); expect(interval(state("stuck"))).toBe(false);
  expect(interval(state("new", "stuck"))).toBe(3000);
  vi.setSystemTime(120999); expect(interval(state("new", "stuck"))).toBe(3000);
  vi.setSystemTime(121000); expect(interval(state("new", "stuck"))).toBe(false);
});
it("keeps a provider preview mounted while pending and only shimmers its title", () => {
  const video: ContentItem = { ...item, type: "youtube", link: "https://youtu.be/dQw4w9WgXcQ" };
  const view = render(h(ContentPreview, { item: { ...video, enrichment: { status: "pending" } }, size: "grid" }));
  const play = screen.getByRole("button", { name: "Play Fetched title" });
  expect(screen.getByRole("status", { name: "Fetching preview" })).toBeTruthy();
  view.rerender(h(ContentPreview, { item: video, size: "grid" }));
  expect(screen.queryByRole("status", { name: "Fetching preview" })).toBeNull();
  expect(screen.getByRole("button", { name: "Play Fetched title" })).toBe(play);
});
it("React Query polls pending results and stops when enrichment is done", async () => {
  vi.useFakeTimers(); let pending = true;
  vi.mocked(request).mockImplementation(async () => ({ contents: [{ ...item, enrichment: { status: pending ? "pending" : "done" } }], nextCursor: null }));
  function Probe() { const query = useFetchUserContent("synthetic"); return h("p", null, query.data?.[0].enrichment?.status); }
  render(h(QueryClientProvider, { client }, h(Probe)));
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(request).toHaveBeenCalledOnce();
  pending = false;
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  expect(request).toHaveBeenCalledTimes(2);
});
it("shows detail metadata and disables Refresh preview during the request", async () => {
  vi.mocked(request).mockImplementation(() => new Promise(() => {}));
  localStorage.setItem("token", "synthetic");
  render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(ContentCard, { content: { ...item, meta: { ...item.meta, author: "Author" } }, setcardopen: vi.fn(), onOpenItem: vi.fn() })))));
  expect(screen.getByText("By Author")).toBeTruthy();
  const button = screen.getByRole("button", { name: "Refresh preview" });
  await userEvent.setup().click(button);
  expect(request).toHaveBeenCalledWith("/content/id/enrich", expect.objectContaining({ method: "POST" }));
  expect((screen.getByRole("button", { name: "Refreshing preview..." }) as HTMLButtonElement).disabled).toBe(true);
});
it("renders multi-line notes in the detail view as lines of plain text", () => {
  const notes = "First line\nSecond line\n<b>not bold</b>";
  render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(ContentCard, { content: { ...item, type: "youtube", link: "https://youtu.be/dQw4w9WgXcQ", notes }, setcardopen: vi.fn(), onOpenItem: vi.fn() })))));
  const rendered = screen.getByText(/First line/);
  expect(rendered.textContent).toBe(notes);
  expect(rendered.className).toContain("whitespace-pre-wrap");
  expect(rendered.querySelector("b")).toBeNull();
});
it("can edit notes on a link captured without a user title", async () => {
  vi.mocked(request).mockResolvedValue({ message: "Updated." });
  function Editor() { const context = useContext(AuthContext); return h(AuthContext.Provider, { value: { ...context, token: "synthetic", editData: item } }, h(EditContent, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() })); }
  render(h(QueryClientProvider, { client }, h(Editor)));
  await userEvent.setup().click(screen.getByRole("button", { name: /update your neuron/ }));
  expect(request).toHaveBeenCalledWith("/content/id", expect.objectContaining({ method: "PUT" }));
  expect(JSON.parse(vi.mocked(request).mock.calls[0][1]!.body as string).title).toBeUndefined();
});
it.each(["note", "article"] as const)("editing a %s shows its type and preserves multi-line notes", async type => {
  vi.mocked(request).mockResolvedValue({ message: "Updated." });
  const editData = { ...item, title: "First", type, notes: "First\nSecond" };
  function Editor() { const context = useContext(AuthContext); return h(AuthContext.Provider, { value: { ...context, token: "synthetic", editData } }, h(EditContent, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() })); }
  render(h(QueryClientProvider, { client }, h(Editor)));
  expect((screen.getByRole("combobox", { name: "Content type" }) as HTMLSelectElement).value).toBe(type);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Add your thoughts.."), " line");
  await user.click(screen.getByRole("button", { name: /update your neuron/ }));
  expect(JSON.parse(vi.mocked(request).mock.calls[0][1]!.body as string)).toMatchObject({ type, notes: "First\nSecond line" });
});
