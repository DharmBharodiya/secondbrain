import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import { ApiError, request } from "../src/api/client";
import { createQueryClient } from "../src/api/queryClient";
// Loaded up front: a first import inside a test would count against its timeout.
import "../src/components/palette/CommandPalette";
import "../src/components/ask/AskPanel";
import "../src/components/Settings";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView = () => {};

const item = (title: string, extra: object = {}) => ({ _id: title, title, type: "note", link: "", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...extra });
const linked = item("Bread", { type: "article", link: "https://example.com/bread", meta: { siteName: "Example Kitchen", thumbnailUrl: "https://example.com/bread.jpg" }, matchReasons: ["title", "meaning"] });
let client: QueryClient;
let search: (query: string, signal: AbortSignal) => Promise<unknown>;
let sharing: { enabled: boolean; path: string | null };
const wait = (ms = 50) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const calls = (part: string) => vi.mocked(request).mock.calls.filter(([path]) => path.includes(part));
const results = (contents: unknown[], mode = "hybrid") => ({ searchResults: contents, nextCursor: null, mode });

beforeEach(async () => {
  vi.useFakeTimers();
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  localStorage.setItem("token", "synthetic");
  client = createQueryClient(); sharing = { enabled: true, path: "/brain/board" };
  search = async () => results([linked, item("Butter")]);
  vi.mocked(request).mockReset().mockImplementation(async (path, options) => {
    if (path === "/content/inbox/count") return { count: 3 };
    if (path.endsWith("/opened")) return { message: "Open recorded.", lastOpenedAt: "2026-01-02", openCount: 1 };
    if (path.startsWith("/content/search")) return search(new URLSearchParams(path.split("?")[1]).get("q")!, options!.signal!);
    if (path.includes("view=recent")) return { contents: [item("Recent one"), item("Recent two")], nextCursor: null };
    if (path.includes("view=inbox")) return { contents: [item("Waiting", { inInbox: true })], nextCursor: null };
    if (path.startsWith("/content")) return { contents: [item("Library item")], nextCursor: null };
    if (path.startsWith("/star")) return { starredPosts: [], nextCursor: null };
    if (path === "/user") return { user: { username: "Owner" } };
    if (path === "/ask") return { answer: "Warm [1].", confidence: "high", conversationId: "c1", citations: [] };
    if (path === "/ask/conversations") return { conversations: [] };
    if (path === "/export") return { schemaVersion: 1, exportedAt: "2026-01-01T00:00:00Z" };
    return sharing;
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); });
async function mount() { render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard))))); await wait(); }
async function shortcut() { fireEvent.keyDown(document.activeElement!, { key: "k", ctrlKey: true }); await wait(); await wait(); }
async function open() { await mount(); await shortcut(); }
const palette = () => screen.queryByRole("dialog", { name: "Command palette" });
const box = () => screen.getByRole("combobox");
const options = () => screen.queryAllByRole("option").map(option => option.textContent!.trim());
const option = (name: RegExp) => screen.getByRole("option", { name });
const highlighted = () => screen.getByRole("option", { selected: true }).textContent;
const enterText = (value: string) => { fireEvent.change(box(), { target: { value } }); };
async function type(value: string) { enterText(value); await wait(300); await wait(); }
async function press(key: string, init: object = {}) { fireEvent.keyDown(box(), { key, ...init }); await wait(); await wait(); }

it("opens with the shortcut from a focused input, closes with it or Escape, and restores focus", async () => {
  await mount();
  const input = screen.getByRole("searchbox", { name: "Search your archive" }); input.focus();
  for (const closing of [shortcut, () => press("Escape")]) {
    await shortcut(); expect(palette()).toBeTruthy(); expect(document.activeElement).toBe(box());
    await closing(); expect(palette()).toBeNull(); expect(document.activeElement).toBe(input);
  }
  const other = fireEvent.keyDown(input, { key: "k" }); await wait();
  expect(other).toBe(true); expect(palette()).toBeNull();
});
it.each([["Win32", "Ctrl K", "ctrlKey", "metaKey"], ["MacIntel", "⌘K", "metaKey", "ctrlKey"]])("on %s shows %s and opens with that modifier only", async (platform, label, used, unused) => {
  vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
  await mount();
  const button = screen.getByRole("button", { name: "Command palette" });
  expect(button.textContent).toBe(label);
  fireEvent.keyDown(document.body, { key: "k", [unused]: true }); await wait(); expect(palette()).toBeNull();
  fireEvent.keyDown(document.body, { key: "k", [used]: true }); await wait(); expect(palette()).toBeTruthy();
  await press("Escape");
  fireEvent.click(button); await wait(); expect(palette()!.className).toContain("inset-0");
  await press("Escape"); expect(document.activeElement).toBe(button);
});
it("starts with recent items and every action, offering the board link only while sharing is on", async () => {
  await open();
  expect(options()).toEqual(["Recent one Note", "Recent two Note", "New capture", "Go to Inbox 3(3 new)", "Library", "Starred", "Settings", "Toggle theme", "Copy board link", "Export my data"]);
  expect(calls("view=recent")[0]![0]).toContain("limit=5"); expect(calls("/content/search")).toHaveLength(0);
  cleanup(); client.clear(); sharing = { enabled: false, path: "/brain/board" };
  await open(); expect(options()).toContain("Export my data"); expect(options()).not.toContain("Copy board link");
});
const run = async (name: RegExp) => { await shortcut(); fireEvent.click(option(name)); await wait(); await wait(); };
it("runs actions: views", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "bread" } }); await wait(400);
  await run(/Go to Inbox/); expect(palette()).toBeNull(); expect(calls("view=inbox")).not.toHaveLength(0);
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  await run(/^Library/); expect(screen.getByRole("button", { name: "Open Library item" })).toBeTruthy();
  await run(/^Starred/); expect(screen.queryByRole("button", { name: "Open Library item" })).toBeNull();
});
it("runs actions: theme, copy and export", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() });
  const download = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await mount();
  await run(/Toggle theme/); expect(localStorage.getItem("theme")).toBe("dark");
  await run(/Copy board link/); expect(writeText).toHaveBeenCalledWith(window.location.origin + "/brain/board");
  expect(screen.getByText("Board link copied.")).toBeTruthy();
  fireEvent.click(option(/Export my data/)); await wait(); expect(download).toHaveBeenCalledOnce();
  expect(screen.getByText("Your archive has been exported.")).toBeTruthy();
});
it("runs actions: settings and capture", async () => {
  await mount(); await run(/^Settings/); expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  await run(/New capture/); expect((screen.getByLabelText("Paste a link or write a note") as HTMLTextAreaElement).value).toBe("");
});
it("filters actions as you type, with loose matches below the items", async () => {
  await open();
  enterText("sett"); await wait(0); expect(options()).toEqual(["Settings"]);
  await type("stngs"); expect(options().at(-1)).toBe("Settings"); expect(highlighted()).toContain("Bread");
  await type("export"); expect(options()[0]).toBe("Export my data"); expect(highlighted()).toContain("Export my data");
});
it("offers to ask about the text, but never as what a quick Enter does", async () => {
  search = () => new Promise(() => {});
  await open(); enterText("bread"); await wait(0); expect(options()).toEqual([]);
  await press("Enter"); expect(palette()).toBeTruthy(); expect(calls("/ask")).toHaveLength(0);
  search = async () => results([linked]); await type("bread?"); expect(options().at(-1)).toBe("Ask Archive: bread?"); expect(highlighted()).toContain("Bread");
  await press("ArrowDown"); expect(highlighted()).toBe("Ask Archive: bread?");
  await press("Enter"); expect(palette()).toBeNull();
  const [[, sent]] = calls("/ask"); expect(JSON.parse(String(sent!.body))).toEqual({ question: "bread?" });
});
it("waits 250 ms, aborts the previous request and keeps its results on screen meanwhile", async () => {
  const signals: Record<string, AbortSignal> = {};
  const finish: Record<string, (value: unknown) => void> = {};
  search = (query, signal) => new Promise(resolve => { signals[query] = signal; finish[query] = resolve; });
  await open();
  enterText("b"); await wait(100); enterText("br"); await wait(200); expect(calls("/content/search")).toHaveLength(0);
  await wait(60); expect(Object.keys(signals)).toEqual(["br"]);
  expect(calls("/content/search")[0]![0]).toContain("limit=8");
  finish.br!(results(Array.from({ length: 12 }, (_, i) => item(`First ${i}`)))); await wait();
  expect(options().filter(text => text.startsWith("First"))).toHaveLength(8);
  await type("bre"); expect(options()[0]).toContain("First 0");
  await type("brea"); expect(signals.bre!.aborted).toBe(true); expect(signals.brea!.aborted).toBe(false);
  finish.bre!(results([item("Stale")])); finish.brea!(results([item("Fresh")])); await wait();
  expect(options()).toEqual(["Fresh Note", "Ask Archive: brea"]);
});
it("shows each result's thumbnail, title, site or type, and match reasons", async () => {
  await open(); await type("bread");
  const row = option(/Bread/);
  expect(row.textContent).toContain("Example Kitchen"); expect(within(row).getByText("title")).toBeTruthy(); expect(within(row).getByText("meaning")).toBeTruthy();
  const image = row.querySelector("img")!;
  expect(image.getAttribute("loading")).toBe("lazy");
  fireEvent.error(image); expect(within(row).getByTestId("thumbnail-fallback")).toBeTruthy();
  expect(within(option(/Butter/)).getByTestId("thumbnail-fallback")).toBeTruthy();
});
it("notes word-only results", async () => {
  await open(); await type("bread"); expect(screen.queryByText("Word search only")).toBeNull();
  search = async () => results([linked], "lexical");
  await type("breads"); expect(screen.getByText("Word search only")).toBeTruthy();
});
it("explains a rate limit, keeps the results and does not retry", async () => {
  await open(); await type("bread");
  search = async () => { throw new ApiError(429, "rate_limited", "Too many requests."); };
  await type("bread oven"); await wait(30000);
  expect(within(palette()!).getByText(/You're searching very fast/)).toBeTruthy();
  expect(options()[0]).toContain("Bread"); expect(calls("/content/search")).toHaveLength(2);
});
it("offers to save an unmatched search as a note", async () => {
  search = async () => results([]);
  await open(); await type("zzz idea");
  expect(screen.getByText("Nothing found")).toBeTruthy(); expect(highlighted()).toBe('Save "zzz idea" as a note');
  await press("Enter"); expect(palette()).toBeNull();
  expect((screen.getByLabelText("Paste a link or write a note") as HTMLTextAreaElement).value).toBe("zzz idea");
});
it("moves with the arrows and opens the detail with Enter, counting one open and returning focus afterwards", async () => {
  await mount(); const input = screen.getByRole("searchbox"); input.focus();
  await shortcut(); await type("bread");
  expect(highlighted()).toContain("Bread"); await press("ArrowDown"); expect(highlighted()).toContain("Butter");
  await press("Enter");
  expect(palette()).toBeNull();
  expect(within(screen.getByRole("dialog", { name: "Content details" })).getAllByText("Butter").length).toBeGreaterThan(0);
  expect(calls("/opened").map(([path]) => path)).toEqual(["/content/Butter/opened"]);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" }); await wait();
  expect(screen.queryByRole("dialog")).toBeNull(); expect(document.activeElement).toBe(input);
});
it.each(["ctrlKey", "metaKey"])("opens the source link in a new tab with %s+Enter, or the detail without a link", async key => {
  const tab = vi.spyOn(window, "open").mockReturnValue(null);
  await open(); await type("bread"); await press("Enter", { [key]: true });
  expect(tab).toHaveBeenCalledExactlyOnceWith("https://example.com/bread", "_blank", "noopener,noreferrer");
  expect(palette()).toBeNull(); expect(screen.queryByRole("dialog")).toBeNull();
  expect(calls("/opened").map(([path]) => path)).toEqual(["/content/Bread/opened"]);
  await shortcut(); await type("bread"); await press("ArrowDown"); await press("Enter", { [key]: true });
  expect(tab).toHaveBeenCalledOnce(); expect(screen.getByRole("dialog", { name: "Content details" })).toBeTruthy();
});
it.each(["", "bread", "zzz"])("has no axe violations with %j typed", async value => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  if (value === "zzz") search = async () => results([], "lexical");
  await open(); if (value) await type(value);
  vi.useRealTimers();
  const result = await axe.run(palette()!, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.html) }))).toEqual([]);
});
