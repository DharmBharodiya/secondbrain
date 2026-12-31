import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import ContentForm from "../src/components/ContentForm";
import Dashboard from "../src/pages/Dashboard";
import { request } from "../src/api/client";
import { contentData } from "../src/api/contentCache";
import { afterDelay } from "./delay";
import type { ContentItem } from "../src/api/types";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
const url = "https://youtu.be/dQw4w9WgXcQ?si=share";
const saved: ContentItem = { _id: "saved", title: "Saved earlier", type: "article", link: "https://example.com/story", canonicalUrl: "https://example.com/story", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2025-03-04T12:00:00.000Z", updatedAt: "2025-03-04T12:00:00.000Z", enrichment: { status: "done" } };
let client: QueryClient;
let lookup: () => Promise<unknown>;
beforeEach(() => {
  localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  lookup = async () => ({ matches: [saved] });
  vi.mocked(request).mockImplementation(async path => path.startsWith("/content/lookup") ? lookup() : { message: "Content added." });
});
afterEach(() => { cleanup(); vi.useRealTimers(); client.clear(); localStorage.clear(); vi.clearAllMocks(); });
function mount(element: React.ReactNode) { return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element)))); }
const field = () => screen.getByLabelText("Paste a link or write a note");
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const enter = (value: string) => afterDelay(400, () => type(value));
const calls = (prefix: string) => vi.mocked(request).mock.calls.filter(([path]) => path.startsWith(prefix));
const posts = () => vi.mocked(request).mock.calls.filter(([path, options]) => path === "/content" && options?.method === "POST");
const form = (close = vi.fn(), open = vi.fn()) => { mount(h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: close, onOpenExisting: open })); return { close, open }; };
it("waits 400 ms after the last change and looks the URL up once", async () => {
  vi.useFakeTimers(); form();
  type("https://youtu.be/dQw4"); await act(() => vi.advanceTimersByTimeAsync(399));
  type(url); await act(() => vi.advanceTimersByTimeAsync(399));
  expect(calls("/content/lookup")).toHaveLength(0);
  await act(() => vi.advanceTimersByTimeAsync(1)); await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(calls("/content/lookup").map(([path]) => path)).toEqual(["/content/lookup?url=" + encodeURIComponent(url)]);
  expect(screen.getByRole("status", { name: "Already saved" }).textContent).toContain("You saved this on Mar 4, 2025");
});
it.each(["A note", `${url} great read`, `${url}\nMy thoughts`, "   "])("never looks up the note %j", async value => {
  vi.useFakeTimers(); form(); type(value); await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(calls("/content/lookup")).toHaveLength(0);
});
it("removes the notice as soon as the field no longer holds that URL", async () => {
  form(); await enter(url); await screen.findByText(/You saved this on/); type(url + " a note");
  expect(screen.queryByText(/You saved this on/)).toBeNull();
});
it("Save anyway creates the item with everything entered", async () => {
  const { close, open } = form(); await enter(url);
  fireEvent.change(screen.getByLabelText("Title (optional - we'll fill it in)"), { target: { value: "Second copy" } });
  fireEvent.click(await screen.findByRole("button", { name: "Save anyway" }));
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  expect(posts()).toHaveLength(1); const body = posts()[0][1]!.body as FormData;
  expect(body.get("link")).toBe(url); expect(body.get("title")).toBe("Second copy"); expect(open).not.toHaveBeenCalled();
});
it.each([["fails", async () => { throw new Error("offline"); }], ["never answers", () => new Promise(() => {})], ["finds nothing", async () => ({ matches: [] })]])("saving works when the lookup %s", async (_name, result) => {
  lookup = result; const { close } = form(); await enter(url);
  await waitFor(() => expect(calls("/content/lookup")).toHaveLength(1));
  expect(screen.queryByText(/You saved this/)).toBeNull(); expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /add to your archive/ }));
  await waitFor(() => expect(close).toHaveBeenCalledWith(false)); expect(posts()).toHaveLength(1);
});
it("Open it closes the form and shows an item that is not in the loaded pages, following later cache changes", async () => {
  client.setQueryData(["user", "synthetic"], { user: { username: "Owner" } });
  client.setQueryData(["userContent", "synthetic"], contentData([])); client.setQueryData(["starredContent", "synthetic"], contentData([]));
  client.setQueryData(["boardSharing", "synthetic"], { enabled: false, path: null });
  vi.mocked(request).mockImplementation(async path => path.startsWith("/content/lookup") ? lookup()
    : path.endsWith("/visibility") ? { sharing: "public" } : path.startsWith("/content") ? { contents: [], nextCursor: null } : path.startsWith("/star") ? { starredPosts: [], nextCursor: null } : { message: "ok" });
  mount(h(Dashboard)); fireEvent.click(screen.getByRole("button", { name: "Add content" }));
  await screen.findByRole("dialog", { name: "Add content" }); await enter(saved.link);
  fireEvent.click(await screen.findByRole("button", { name: "Open it" }));
  const details = await screen.findByRole("dialog", { name: "Content details" });
  expect(within(details).getByRole("heading", { name: "Saved earlier" })).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: "Add content" })).toBeNull(); expect(posts()).toHaveLength(0);
  lookup = async () => ({ matches: [{ ...saved, sharing: "public" }] });
  fireEvent.click(within(details).getByRole("button", { name: "Toggle visibility" }));
  await waitFor(() => expect(within(details).getByRole("button", { name: "Toggle visibility" }).textContent).toBe("public"));
});
