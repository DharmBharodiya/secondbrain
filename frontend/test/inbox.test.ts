import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import { ApiError, request } from "../src/api/client";
import type { ContentItem } from "../src/api/types";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
const make = (id: string, extra: Partial<ContentItem> = {}): ContentItem => ({ _id: id, title: id, type: "note", link: "", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", intent: null, why: null, lastOpenedAt: null, openCount: 0, inInbox: false, ...extra });
let client: QueryClient;
let items: ContentItem[];
let gate: ((path: string) => Promise<void>) | undefined;
// A small server: triage rules mirror the API so refetches agree with optimistic changes.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  localStorage.setItem("token", "synthetic"); gate = undefined;
  items = [make("Alpha", { inInbox: true }), make("Beta", { inInbox: true }), make("Gamma", { intent: "learn", why: "for work" }), make("Delta", { intent: "try" })];
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(request).mockImplementation(async (path, options) => {
    const url = new URL(path, "https://api.example"), [, root, id, action] = url.pathname.split("/");
    if (options?.method && gate) await gate(path);
    const change = (patch: Partial<ContentItem>) => { items = items.map(item => item._id === id ? { ...item, ...patch } : item); };
    if (url.pathname === "/content/inbox/count") return { count: items.filter(item => item.inInbox).length };
    if (action === "opened") { change({ inInbox: false, openCount: 1 }); return { message: "ok", lastOpenedAt: "2026-01-02T00:00:00.000Z", openCount: 1 }; }
    if (action === "triage") { change({ inInbox: false }); return { message: "ok" }; }
    if (options?.method === "PUT") { const patch = JSON.parse(options.body as string); change({ ...patch, ...(patch.intent || patch.why ? { inInbox: false } : {}) }); return { message: "ok" }; }
    if (root === "content") {
      const intent = url.searchParams.get("intent"), inbox = url.searchParams.get("view") === "inbox", query = url.searchParams.get("q") ?? "";
      const contents = items.filter(item => (!intent || item.intent === intent) && (!inbox || item.inInbox) && item.title.includes(query));
      return { contents, searchResults: contents, nextCursor: null, starredIds: [] };
    }
    if (root === "star") return { starredPosts: [], nextCursor: null };
    if (root === "user") return { user: { username: "Owner" } };
    return { enabled: false, path: null };
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.clearAllMocks(); });
const mount = () => render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard)))));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const badge = () => screen.queryByTestId("inbox-badge")?.textContent;
const calls = (path: string) => vi.mocked(request).mock.calls.filter(([called]) => called === path);
const cards = () => screen.queryAllByRole("button", { name: /^Open (?!menu)/ }).map(item => item.getAttribute("aria-label")!.slice(5));
async function openInbox() { mount(); await waitFor(() => expect(badge()).toBe("2")); fireEvent.click(button(/^Inbox/)); await screen.findByRole("button", { name: "Mark as seen: Alpha" }); }
const violations = async () => (await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id);

it("marks items as seen, updating the count and list before the server answers", async () => {
  await openInbox(); expect(cards()).toEqual(["Alpha", "Beta"]); expect(button("Inbox (2 new)").getAttribute("aria-pressed")).toBe("true");
  let release = () => {}; gate = () => new Promise(resolve => { release = resolve; });
  fireEvent.click(button("Mark as seen: Alpha"));
  await waitFor(() => { expect(cards()).toEqual(["Beta"]); expect(badge()).toBe("1"); });
  expect(items[0].inInbox).toBe(true); expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Inbox" }));
  await act(async () => release()); gate = undefined;
  await waitFor(() => expect(items[0].inInbox).toBe(false));
  fireEvent.click(button("Mark as seen: Beta"));
  expect(await screen.findByText("You're all caught up")).toBeTruthy(); await waitFor(() => expect(badge()).toBeUndefined());
});
it.each([["Mark as seen", "Mark as seen: Alpha"], ["an intent chip", "To try"]])("puts the item and count back when %s fails", async (_name, name) => {
  await openInbox(); let fail: (error: Error) => void = () => {}; gate = () => new Promise((_resolve, reject) => { fail = reject; });
  const row = button("Open Alpha").closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name })); await waitFor(() => expect(cards()).toEqual(["Beta"]));
  await act(async () => fail(new ApiError(500, "internal", "Server error")));
  expect((await screen.findByRole("alert")).textContent).toContain("Alpha is back in your Inbox. Server error");
  expect(cards()).toEqual(["Alpha", "Beta"]); await waitFor(() => expect(badge()).toBe("2"));
});
it("rolls back only the failed item when two are triaged together", async () => {
  await openInbox(); let fail: (error: Error) => void = () => {};
  gate = path => path.includes("Alpha") ? new Promise((_resolve, reject) => { fail = reject; }) : Promise.resolve();
  fireEvent.click(button("Mark as seen: Alpha")); await waitFor(() => expect(cards()).toEqual(["Beta"]));
  fireEvent.click(button("Mark as seen: Beta")); await waitFor(() => expect(cards()).toEqual([]));
  await act(async () => fail(new Error("offline")));
  await waitFor(() => { expect(cards()).toEqual(["Alpha"]); expect(badge()).toBe("1"); });
});
it("choosing an intent in the Inbox saves it and files the item", async () => {
  await openInbox(); fireEvent.click(within(button("Open Alpha").closest("li")!).getByRole("button", { name: "Inspiration" }));
  await waitFor(() => expect(cards()).toEqual(["Beta"])); await waitFor(() => expect(items[0]).toMatchObject({ intent: "inspiration", inInbox: false }));
  fireEvent.click(button("Back to library")); const card = (await screen.findByRole("button", { name: "Open Alpha" })).closest("article")!;
  await waitFor(() => expect(card.textContent).toContain("Intent: Inspiration"));
});
it("records one open, keeps the detail visible after the item leaves the Inbox, and restores focus", async () => {
  await openInbox(); button("Open Alpha").focus(); fireEvent.click(button("Open Alpha"));
  const detail = await screen.findByRole("dialog", { name: "Content details" });
  await waitFor(() => expect(screen.getByTestId("inbox-badge").textContent).toBe("1"));
  expect(within(detail).getByRole("heading", { name: "Alpha" })).toBeTruthy(); expect(calls("/content/Alpha/opened")).toHaveLength(1);
  fireEvent.click(within(detail).getByRole("button", { name: "Close Content details" }));
  await waitFor(() => expect(cards()).toEqual(["Beta"]));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Inbox" })));
});
it("counts each opening of the detail once and ignores a failed record", async () => {
  mount(); gate = async () => { throw new Error("offline"); };
  for (let opened = 1; opened <= 2; opened++) {
    fireEvent.click(await screen.findByRole("button", { name: "Open Gamma" }));
    const detail = await screen.findByRole("dialog", { name: "Content details" });
    await waitFor(() => expect(calls("/content/Gamma/opened")).toHaveLength(opened));
    expect(within(detail).queryByRole("alert")).toBeNull();
    fireEvent.click(within(detail).getByRole("button", { name: "Close Content details" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  }
});
it("filters the library and search by intent and labels cards", async () => {
  mount(); await waitFor(() => expect(cards()).toEqual(["Alpha", "Beta", "Gamma", "Delta"]));
  expect(button("Open Gamma").closest("article")!.textContent).toContain("Intent: To learn");
  expect(button("Open Alpha").closest("article")!.textContent).not.toContain("Intent:");
  const filter = () => within(screen.getByRole("group", { name: "Filter by intent" }));
  fireEvent.click(filter().getByRole("button", { name: "To learn" })); await waitFor(() => expect(cards()).toEqual(["Gamma"]));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } });
  await waitFor(() => expect(vi.mocked(request).mock.calls.some(([path]) => path.startsWith("/content/search?") && path.includes("intent=learn"))).toBe(true));
  await waitFor(() => expect(cards()).toEqual(["Gamma"]));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  fireEvent.click(filter().getByRole("button", { name: "Reference" })); expect(await screen.findByText('Nothing saved as "Reference" yet')).toBeTruthy();
  fireEvent.click(filter().getByRole("button", { name: "Reference" })); await waitFor(() => expect(cards()).toHaveLength(4));
});
it("edits intent and why in the detail, staying open when the item leaves the active filter", async () => {
  mount(); await screen.findByRole("button", { name: "Open Gamma" });
  fireEvent.click(within(screen.getByRole("group", { name: "Filter by intent" })).getByRole("button", { name: "To learn" }));
  await waitFor(() => expect(cards()).toEqual(["Gamma"])); fireEvent.click(button("Open Gamma"));
  const detail = within(await screen.findByRole("dialog", { name: "Content details" }));
  expect(detail.getByText("for work")).toBeTruthy(); fireEvent.click(detail.getByRole("button", { name: "Edit intent" }));
  fireEvent.click(detail.getByRole("button", { name: "To share" })); fireEvent.change(detail.getByLabelText("Why? (optional)"), { target: { value: "team chat" } });
  gate = async () => { throw new Error("Save failed"); }; fireEvent.click(detail.getByRole("button", { name: "Save" }));
  expect((await detail.findByRole("alert")).textContent).toBe("Save failed");
  gate = undefined; fireEvent.click(detail.getByRole("button", { name: "Save" }));
  const edit = await detail.findByRole("button", { name: "Edit intent" }); expect(items[2]).toMatchObject({ intent: "share", why: "team chat" });
  expect(detail.getByText("team chat")).toBeTruthy(); expect(detail.getByText("To share")).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(edit));
});
it("refreshes the count after a save", async () => {
  mount(); await waitFor(() => expect(badge()).toBe("2")); fireEvent.click(button("Add content"));
  fireEvent.change(await screen.findByLabelText("Paste a link or write a note"), { target: { value: "New note" } });
  items = [make("New note", { inInbox: true }), ...items]; fireEvent.click(button(/add to your archive/));
  await waitFor(() => expect(badge()).toBe("3"));
});
it("shows the Inbox in the mobile menu and closes the menu when chosen", async () => {
  mount(); await waitFor(() => expect(badge()).toBe("2")); fireEvent.click(button("Open menu"));
  const menu = await screen.findByRole("dialog", { name: "Navigation" }); fireEvent.click(within(menu).getByRole("button", { name: "Inbox (2 new)" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); expect(await screen.findByRole("button", { name: "Mark as seen: Alpha" })).toBeTruthy();
});
it("offers a retry when the Inbox fails to load", async () => {
  const respond = vi.mocked(request).getMockImplementation()!; let broken = true;
  vi.mocked(request).mockImplementation(async (path, options) => { if (broken && path.includes("view=inbox")) throw new Error("offline"); return respond(path, options); });
  mount(); fireEvent.click(button(/^Inbox/)); const alert = await screen.findByText(/Unable to load your Inbox/); broken = false;
  fireEvent.click(within(alert).getByRole("button", { name: "Retry" })); expect(await screen.findByRole("button", { name: "Open Alpha" })).toBeTruthy();
});
it("has no serious axe violations in the library filters, Inbox, empty Inbox or detail editor", async () => {
  mount(); await screen.findByRole("button", { name: "Open Gamma" }); expect(await violations()).toEqual([]);
  fireEvent.click(button("Open Gamma")); fireEvent.click(await screen.findByRole("button", { name: "Edit intent" })); expect(await violations()).toEqual([]);
  fireEvent.click(button("Close Content details")); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(button(/^Inbox/)); await screen.findByRole("button", { name: "Open Alpha" }); expect(await violations()).toEqual([]);
  items = []; await act(async () => { await client.invalidateQueries(); }); await screen.findByText("You're all caught up"); expect(await violations()).toEqual([]);
});
