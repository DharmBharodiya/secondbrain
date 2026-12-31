import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import AskAnswer from "../src/components/ask/AskAnswer";
import Dashboard from "../src/pages/Dashboard";
// Loaded up front: a first import inside a test would count against its timeout.
import "../src/components/palette/CommandPalette";
import "../src/components/revisit/RevisitList";
import "../src/components/Settings";
import { useSetVisibility } from "../src/hooks/useContentQueries";
import { ApiError, request } from "../src/api/client";
import { contentData, contentItems, type ContentData } from "../src/api/contentCache";
import { createQueryClient } from "../src/api/queryClient";
import { afterDelay } from "./delay";
import type { ContentItem } from "../src/api/types";
import type { RevisitAction, RevisitToday } from "../../backend/src/shared/revisit";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
for (const name of ["IntersectionObserver", "ResizeObserver"]) vi.stubGlobal(name, class { observe() {} unobserve() {} disconnect() {} });

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const make = (id: string) => ({ _id: id, title: id, type: "note", link: "", notes: `Notes of ${id}`, tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", archivedAt: null as string | null });
let client: QueryClient, items: ReturnType<typeof make>[], user: Record<string, unknown>;
let board: { enabled: boolean; path: string | null }, publicTrails: number;
let decisions: Record<string, RevisitAction | null>, opened: Set<string>, gate: ((path: string) => Promise<void>) | undefined;
// A small server: decisions and archiving mirror the API, so refetches agree with optimistic changes.
const today = (): RevisitToday => {
  const entries = Object.entries(decisions).map(([id, action]) => ({ item: { id, displayTitle: id, type: "note", thumbnail: "", siteName: "", link: "" }, reasonCode: "try_unopened" as const, reason: `Reason for ${id}`, action, opened: opened.has(id) }));
  return { enabled: user.revisitEnabled as boolean, date: "2026-12-28", entries: user.revisitEnabled ? entries : [], remaining: user.revisitEnabled ? entries.filter(entry => !entry.action).length : 0, nextListAt: new Date(2126, 11, 29).toISOString() };
};
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  Element.prototype.scrollIntoView = vi.fn(); // Missing in jsdom.
  localStorage.setItem("token", "synthetic"); client = createQueryClient(); gate = undefined; board = { enabled: true, path: "/brain/board" }; publicTrails = 0;
  items = ["Alpha", "Beta", "Gamma"].map(make); decisions = { Alpha: null, Beta: null }; opened = new Set();
  user = { username: "Owner", revisitEnabled: true, revisitPerDay: 5, timeZone: zone };
  vi.mocked(request).mockReset().mockImplementation(async (path, options) => {
    const url = new URL(path, "https://api.example"), [, root, id, action] = url.pathname.split("/");
    if (options?.method && gate) await gate(path);
    const archive = (value: string | null) => { items = items.map(item => item._id === id || item._id === action ? { ...item, archivedAt: value } : item); };
    if (path === "/revisit/today") return today();
    if (root === "revisit") {
      decisions[id] = action === "undo" ? null : action as RevisitAction;
      items = items.map(item => item._id === id ? { ...item, archivedAt: action === "letgo" ? "2026-12-28T00:00:00Z" : null } : item);
      return { message: { done: "Marked as done.", later: "Coming back in 3 days.", letgo: "Moved to Archived.", undo: "Back on today's list." }[action], ...(action === "letgo" && items.find(item => item._id === id)?.sharing === "public" ? { ...(board.enabled ? { onPublicBoard: true } : {}), ...(publicTrails ? { publicTrailCount: publicTrails } : {}) } : {}) };
    }
    if (path === "/brain/share") {
      if (options?.method) board = { ...board, enabled: JSON.parse(options.body as string).share };
      return board;
    }
    if (action === "visibility") {
      const { sharing } = JSON.parse(options!.body as string);
      items = items.map(item => item._id === id ? { ...item, sharing } : item); return { sharing };
    }
    if (path === "/user/revisit") { user = { ...user, ...JSON.parse(options!.body as string) }; return { message: "Revisit settings saved." }; }
    if (root === "user") return { user };
    if (action === "restore") { archive(null); return { message: "Back in your Library." }; }
    if (action === "opened") { opened.add(id); return { message: "ok", lastOpenedAt: "2026-12-28T00:00:00Z", openCount: 1 }; }
    if (action === "echoes") return { status: "ready", echoes: [] };
    if (path === "/content/inbox/count") return { count: 0 };
    if (id === "search") { const found = items.filter(item => item.title.includes(url.searchParams.get("q")!)); return { searchResults: found, nextCursor: null, starredIds: [] }; }
    if (root === "content" && id) { const content = items.find(item => item._id === id); if (!content) throw new ApiError(404, "not_found", "Content not found."); return { content }; }
    if (root === "content") return { contents: items.filter(item => !!item.archivedAt === (url.searchParams.get("view") === "archived")), nextCursor: null, starredIds: [] };
    if (root === "star") return { starredPosts: [], nextCursor: null };
    return { enabled: false, path: null };
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.restoreAllMocks(); });
const mount = () => { render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard))))); return userEvent.setup(); };
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const badge = () => screen.queryByTestId("revisit-badge")?.textContent;
const cards = () => within(screen.getByRole("region", { name: "Revisit" })).queryAllByRole("heading", { level: 3 }).map(heading => heading.textContent);
const calls = (path: string) => vi.mocked(request).mock.calls.filter(([called]) => called === path);
async function openRevisit() { const pointer = mount(); await waitFor(() => expect(badge()).toBe(String(today().remaining))); await pointer.click(button(/^Revisit/)); await screen.findByRole("region", { name: "Revisit" }); return pointer; }
const violations = async () => (await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id);

it("shows today's cards with their reasons, and the number left in the sidebar", async () => {
  await openRevisit(); expect(cards()).toEqual(["Alpha", "Beta"]);
  expect(screen.getByText("Reason for Alpha")).toBeTruthy(); expect(button("Revisit (2 left today)").getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByRole("group", { name: "Filter by intent" })).toBeNull();
});
it("has no serious axe violations", async () => { await openRevisit(); expect(await violations()).toEqual([]); });
it.each([["Done", "done", "Marked as done."], ["Later", "later", "Coming back in 3 days."], ["Let go", "letgo", "Moved to Archived."]] as const)("%s removes the card at once, and Undo brings it back in its place", async (label, action, message) => {
  const pointer = await openRevisit(); let release = () => {}; gate = () => new Promise(resolve => { release = resolve; });
  await pointer.click(button(`${label}: Alpha`));
  await waitFor(() => { expect(cards()).toEqual(["Beta"]); expect(badge()).toBe("1"); }); expect(decisions.Alpha).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Revisit" }));
  await act(async () => release()); gate = undefined;
  const undo = await screen.findByRole("button", { name: "Undo: Alpha" }); expect(decisions.Alpha).toBe(action);
  expect(screen.getAllByRole("status").some(status => status.textContent === `Alpha: ${message}`)).toBe(true); expect(await violations()).toEqual([]);
  // Undo is the next stop after the heading, which has the focus.
  await pointer.tab(); expect(document.activeElement).toBe(undo); await pointer.keyboard("{Enter}");
  await waitFor(() => { expect(cards()).toEqual(["Alpha", "Beta"]); expect(badge()).toBe("2"); });
  expect(calls("/revisit/Alpha/undo")).toHaveLength(1); expect(screen.queryByTestId("revisit-toast")).toBeNull();
});
it("puts only the failed card back and says so", async () => {
  const pointer = await openRevisit();
  gate = async path => { if (path.includes("Alpha")) throw new ApiError(500, "internal", "Server error."); };
  await pointer.click(button("Done: Beta")); await waitFor(() => expect(decisions.Beta).toBe("done"));
  await pointer.click(button("Done: Alpha"));
  expect((await screen.findByRole("alert")).textContent).toBe("Unable to update Alpha. Server error.");
  await waitFor(() => { expect(cards()).toEqual(["Alpha"]); expect(badge()).toBe("1"); });
});
it("says all done, and when the next list arrives, after the last card", async () => {
  decisions = { Alpha: null }; const pointer = await openRevisit(); await pointer.click(button("Done: Alpha"));
  expect(await screen.findByText("All done for today")).toBeTruthy();
  expect(screen.getByText("Your next list arrives on Sunday, December 29 at 12:00 AM.")).toBeTruthy(); await waitFor(() => expect(badge()).toBeUndefined());
  await waitFor(() => expect(cards()).toEqual([])); expect(await violations()).toEqual([]);
});
it("tells an empty day apart from a finished one", async () => {
  decisions = {}; const pointer = mount(); await pointer.click(button("Revisit"));
  expect(await screen.findByText("Nothing to revisit today")).toBeTruthy(); expect(badge()).toBeUndefined();
});
it("opens an item, records it and keeps its card for a decision", async () => {
  const pointer = await openRevisit(); await pointer.click(button("Open: Alpha"));
  const detail = await screen.findByRole("dialog", { name: "Content details" }); expect(detail.textContent).toContain("Notes of Alpha");
  expect(calls("/content/Alpha/opened")).toHaveLength(1); await pointer.click(within(detail).getByRole("button", { name: "Close Content details" }));
  expect(await screen.findByText(/You opened this today/)).toBeTruthy(); expect(cards()).toEqual(["Alpha", "Beta"]);
  items = []; await pointer.click(button("Open: Beta")); expect((await screen.findByRole("alert")).textContent).toBe("This item has been deleted.");
});
it("tells the server the browser's time zone before asking for the list, and only when it changed", async () => {
  user.timeZone = null; mount(); await waitFor(() => expect(badge()).toBe("2"));
  const order = vi.mocked(request).mock.calls.map(([path]) => path).filter(path => path.includes("revisit"));
  expect(order).toEqual(["/user/revisit", "/revisit/today"]); expect(user.timeZone).toBe(zone);
  await act(async () => { await client.refetchQueries({ queryKey: ["revisit"] }); }); expect(calls("/user/revisit")).toHaveLength(1);
});
it("still loads the list when the time zone cannot be saved", async () => {
  user.timeZone = null; gate = async () => { throw new ApiError(500, "internal", "Server error."); };
  mount(); await waitFor(() => expect(badge()).toBe("2"));
});
it("offers a retry when the list fails to load", async () => {
  const respond = vi.mocked(request).getMockImplementation()!; let broken = true;
  client.setDefaultOptions({ queries: { retry: false } });
  vi.mocked(request).mockImplementation(async (path, options) => { if (broken && path === "/revisit/today") throw new Error("offline"); return respond(path, options); });
  const pointer = mount(); await pointer.click(button("Revisit")); const alert = await screen.findByText(/Unable to load today's list/); broken = false;
  await pointer.click(within(alert).getByRole("button", { name: "Retry" })); await waitFor(() => expect(cards()).toEqual(["Alpha", "Beta"]));
});
it("is in the mobile menu, which closes when it is chosen", async () => {
  const pointer = mount(); await waitFor(() => expect(badge()).toBe("2")); await pointer.click(button("Open menu"));
  await pointer.click(within(await screen.findByRole("dialog", { name: "Navigation" })).getByRole("button", { name: "Revisit (2 left today)" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); await waitFor(() => expect(cards()).toEqual(["Alpha", "Beta"]));
  await pointer.click(button(/^Inbox/)); expect(screen.queryByRole("region", { name: "Revisit" })).toBeNull(); expect(button(/^Revisit/).getAttribute("aria-pressed")).toBe("false");
});
const openSettings = async () => {
  const pointer = mount(); await waitFor(() => expect(badge()).toBe("2")); await pointer.click(button("settings"));
  const toggle = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Show a daily Revisit list" });
  await waitFor(() => expect(toggle.disabled).toBe(false)); return { pointer, toggle };
};
it("can be resized in Settings", async () => {
  const { pointer, toggle } = await openSettings(); const size = (value: string) => screen.getByRole<HTMLInputElement>("radio", { name: value });
  expect(toggle.checked).toBe(true); expect(size("5").checked).toBe(true);
  await pointer.click(size("7")); await waitFor(() => expect(user.revisitPerDay).toBe(7)); await waitFor(() => expect(toggle.disabled).toBe(false)); expect(size("7").checked).toBe(true);
  expect(await violations()).toEqual([]);
});
it("can be turned off in Settings, and leads back there", async () => {
  const { pointer, toggle } = await openSettings();
  await pointer.click(toggle); await waitFor(() => expect(user.revisitEnabled).toBe(false)); await waitFor(() => expect(badge()).toBeUndefined());
  await pointer.click(button("Close Settings")); await pointer.click(button("Revisit")); await pointer.click(await screen.findByRole("button", { name: "Turn it on in Settings" }));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("checkbox", { name: "Show a daily Revisit list" })));
});
const names = () => screen.queryAllByRole("article").map(article => within(article).getByRole("button", { name: /^Open / }).getAttribute("aria-label"));
it("keeps archived items out of the Library, and marks them in search", async () => {
  items[2].archivedAt = "2026-12-27T00:00:00Z"; mount(); const search = (value: string) => afterDelay(300, () => fireEvent.change(screen.getByRole("searchbox"), { target: { value } }));
  await waitFor(() => expect(names()).toEqual(["Open Alpha", "Open Beta"]));
  await search("Gam"); await waitFor(() => expect(names()).toEqual(["Open Gamma"]));
  expect(within(screen.getByRole("article")).getByText("Archived")).toBeTruthy(); expect(screen.queryByRole("button", { name: "Archived" })).toBeNull();
  await search(""); expect(await screen.findByRole("button", { name: "Archived" })).toBeTruthy();
});
it("restores archived items from the Archived filter", async () => {
  items[2].archivedAt = "2026-12-27T00:00:00Z"; const pointer = mount(); await pointer.click(await screen.findByRole("button", { name: "Archived" }));
  await waitFor(() => expect(names()).toEqual(["Open Gamma"])); expect(button("Archived").getAttribute("aria-pressed")).toBe("true");
  await pointer.click(button("Open Gamma")); const detail = within(await screen.findByRole("dialog", { name: "Content details" }));
  await pointer.click(detail.getByRole("button", { name: "Restore to Library" }));
  await waitFor(() => expect(detail.queryByText("Archived")).toBeNull()); expect(calls("/content/Gamma/restore")).toHaveLength(1);
  await pointer.click(detail.getByRole("button", { name: "Close Content details" })); expect(await screen.findByText("Nothing archived here")).toBeTruthy();
  await pointer.click(button("Archived")); await waitFor(() => expect(names()).toEqual(["Open Alpha", "Open Beta", "Open Gamma"]));
});
it("marks archived items in the palette and in Ask's sources", async () => {
  items[2].archivedAt = "2026-12-27T00:00:00Z"; const pointer = mount(); await screen.findByRole("button", { name: "Open Alpha" });
  await pointer.keyboard("{Control>}k{/Control}"); await pointer.click(await screen.findByRole("combobox")); await pointer.paste("a");
  const option = await screen.findByRole("option", { name: /Gamma/ }); expect(option.textContent).toContain("Archived");
  expect((await screen.findByRole("option", { name: /^Alpha/ })).textContent).not.toContain("Archived"); cleanup();
  const source = (n: number, archived?: true) => ({ n, item: { id: `s${n}`, displayTitle: `Source ${n}`, type: "note", thumbnail: "", siteName: "", link: "", ...(archived ? { archived } : {}) } });
  render(h(AskAnswer, { message: { role: "assistant", content: "Yes [1] [2]", citations: [source(1), source(2, true)] }, question: "?", onOpenItem: vi.fn(), onSearch: vi.fn() }));
  const [first, second] = within(screen.getByRole("list", { name: "Sources" })).getAllByRole("listitem");
  expect(first.textContent).not.toContain("Archived"); expect(second.textContent).toContain("Archived");
});

const notice = "This is still on your public board.";
const letGoAlpha = async () => {
  const pointer = mount(); await pointer.click(await screen.findByRole("button", { name: /^Revisit/ }));
  await pointer.click(await screen.findByRole("button", { name: "Let go: Alpha" })); await screen.findByTestId("revisit-toast"); return pointer;
};
const toast = () => within(screen.getByTestId("revisit-toast"));
it("says when a let go item is still public, and makes it private at once on request", async () => {
  items[0].sharing = "public"; const pointer = await letGoAlpha();
  expect(toast().getByText(notice)).toBeTruthy(); expect(screen.getAllByRole("status").some(status => status.textContent?.includes(notice))).toBe(true);
  expect((await axe.run(screen.getByTestId("revisit-toast"), { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
  let release = () => {}; gate = () => new Promise<void>(resolve => { release = resolve; });
  await pointer.click(toast().getByRole("button", { name: "Make private too" }));
  // Before the server answers.
  expect(toast().getByText("It is now private.")).toBeTruthy(); expect(toast().queryByRole("button", { name: "Make private too" })).toBeNull();
  expect(items[0].sharing).toBe("public"); expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Revisit" }));
  release(); await waitFor(() => { expect(items[0].sharing).toBe("private"); });
  expect(calls("/content/Alpha/visibility")).toHaveLength(1); expect(toast().getByRole("button", { name: "Undo: Alpha" })).toBeTruthy();
});
it("offers it again when making the item private fails", async () => {
  items[0].sharing = "public"; const pointer = await letGoAlpha();
  gate = async () => { throw new ApiError(500, "internal_error", "Server unavailable."); };
  await pointer.click(toast().getByRole("button", { name: "Make private too" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Alpha is still public. Server unavailable.");
  expect(toast().getByText(notice)).toBeTruthy(); expect(items[0].sharing).toBe("public");
  gate = undefined; await pointer.click(toast().getByRole("button", { name: "Make private too" }));
  await waitFor(() => { expect(items[0].sharing).toBe("private"); }); expect(screen.queryByRole("alert")).toBeNull();
});
it("rolls the cached item back when making it private fails", async () => {
  const key = ["userContent", "synthetic", "test"], sharing = () => contentItems(client.getQueryData<ContentData>(key))[0]?.sharing;
  client.setQueryData(key, contentData([{ ...items[0], sharing: "public" } as ContentItem]));
  let fail = () => {}; gate = () => new Promise<void>((_resolve, reject) => { fail = () => reject(new ApiError(500, "internal_error", "No.")); });
  const { result } = renderHook(() => useSetVisibility(), { wrapper: ({ children }) => h(QueryClientProvider, { client }, children) });
  act(() => { result.current.mutate({ token: "synthetic", contentId: "Alpha", sharing: "private" }); });
  await waitFor(() => { expect(sharing()).toBe("private"); expect(calls("/content/Alpha/visibility")).toHaveLength(1); });
  act(() => { fail(); }); await waitFor(() => { expect(sharing()).toBe("public"); });
});
it("keeps an item private that another tab has already made private", async () => {
  items[0].sharing = "public"; const pointer = await letGoAlpha(); items[0].sharing = "private";
  await pointer.click(toast().getByRole("button", { name: "Make private too" }));
  await waitFor(() => { expect(calls("/content/Alpha/visibility")).toHaveLength(1); });
  expect(items[0].sharing).toBe("private"); expect(toast().getByText("It is now private.")).toBeTruthy();
});
it.each([["public", "private"], ["private", "public"]])("the visibility button turns a %s item %s, also when another tab was first", async (from, to) => {
  items[0].sharing = from; const pointer = mount(); await pointer.click(await screen.findByRole("button", { name: "Open Alpha" }));
  const toggle = () => within(screen.getByTestId("content-detail")).getByRole("button", { name: "Toggle visibility" });
  expect(toggle().textContent).toBe(from); items[0].sharing = to; await pointer.click(toggle());
  await waitFor(() => { expect(calls("/content/Alpha/visibility")).toHaveLength(1); expect(toggle().textContent).toBe(to); });
  expect(items[0].sharing).toBe(to); expect(calls("/brain/make-public")).toHaveLength(0);
});
it.each([
  ["one trail only", false, 1, "This is still visible in 1 public trail."], ["trails only", false, 2, "This is still visible in 2 public trails."],
  ["the board only", true, 0, notice], ["both", true, 2, "This is still on your public board and in 2 public trails."],
])("names every place where a let go item is still public: %s", async (_name, enabled, count, text) => {
  items[0].sharing = "public"; board.enabled = enabled; publicTrails = count; const pointer = await letGoAlpha();
  expect(toast().getByText(text)).toBeTruthy(); expect(screen.getAllByRole("status").some(status => status.textContent === `Alpha: Moved to Archived. ${text}`)).toBe(true);
  await pointer.click(toast().getByRole("button", { name: "Make private too" })); expect(toast().getByText("It is now private.")).toBeTruthy();
  await waitFor(() => { expect(items[0].sharing).toBe("private"); }); expect(calls("/content/Alpha/visibility")).toHaveLength(1);
});
it("goes on naming the trails when board sharing is turned off while the notice shows", async () => {
  items[0].sharing = "public"; publicTrails = 1; const pointer = await letGoAlpha(); expect(toast().getByText("This is still on your public board and in 1 public trail.")).toBeTruthy();
  await pointer.click(button("Toggle board sharing")); expect(await toast().findByText("This is still visible in 1 public trail.")).toBeTruthy(); expect(toast().getByRole("button", { name: "Make private too" })).toBeTruthy();
});
it("says nothing about the board or trails for a private item", async () => {
  publicTrails = 2; await letGoAlpha(); expect(toast().queryByText(/public trail/)).toBeNull(); expect(toast().queryByText(notice)).toBeNull(); expect(toast().queryByRole("button", { name: "Make private too" })).toBeNull();
});
it("says nothing about a public item that is in neither place", async () => {
  items[0].sharing = "public"; board.enabled = false; await letGoAlpha();
  expect(toast().queryByText(notice)).toBeNull(); expect(toast().queryByRole("button", { name: "Make private too" })).toBeNull();
  expect(screen.getAllByRole("status").some(status => status.textContent?.includes(notice))).toBe(false); expect(toast().getByRole("button", { name: "Undo: Alpha" })).toBeTruthy();
});
it("drops the notice when board sharing is turned off while it shows", async () => {
  items[0].sharing = "public"; const pointer = await letGoAlpha(); expect(toast().getByText(notice)).toBeTruthy();
  await pointer.click(button("Toggle board sharing")); await waitFor(() => { expect(toast().queryByText(notice)).toBeNull(); });
  expect(toast().getByRole("button", { name: "Undo: Alpha" })).toBeTruthy();
});
it("shows the notice when sharing was turned on in another tab", async () => {
  items[0].sharing = "public"; board.enabled = false; const pointer = mount(); await pointer.click(await screen.findByRole("button", { name: /^Revisit/ }));
  await screen.findByRole("button", { name: "Let go: Alpha" }); await waitFor(() => { expect(client.getQueryData(["boardSharing", "synthetic"])).toMatchObject({ enabled: false }); });
  board = { ...board, enabled: true }; await pointer.click(button("Let go: Alpha")); await screen.findByTestId("revisit-toast");
  expect(toast().getByText(notice)).toBeTruthy();
});
