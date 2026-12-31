import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import PaletteChips from "../src/components/colors/PaletteChips";
import Dashboard from "../src/pages/Dashboard";
import { request } from "../src/api/client";
import { createQueryClient } from "../src/api/queryClient";
import { colorBuckets, readColorQuery } from "../src/lib/colors";
import "../src/components/palette/CommandPalette";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView = () => {};

const item = (title: string, extra: object = {}) => ({ _id: title, title, type: "note", link: "", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01", ...extra });
const poster = item("Poster", { palette: [{ hex: "#ff7a00", weight: 0.75 }, { hex: "#1e3a8a", weight: 0.25 }] });
let client: QueryClient;
const wait = (ms = 50) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
beforeEach(() => {
  vi.useFakeTimers(); vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  localStorage.setItem("token", "synthetic"); client = createQueryClient();
  vi.mocked(request).mockReset().mockImplementation(async path => {
    const url = new URL(path, "https://api.example"), color = url.searchParams.get("color");
    if (url.pathname === "/content/inbox/count") return { count: 0 };
    if (path.endsWith("/opened")) return { message: "", lastOpenedAt: "2026-01-02", openCount: 1 };
    if (url.pathname === "/content/search") return { searchResults: [poster], nextCursor: null, mode: "lexical" };
    if (url.pathname === "/content") return { contents: color === "teal" ? [] : color ? [poster] : [poster, item("Note", { palette: [] })], nextCursor: null };
    if (url.pathname === "/user") return { user: { username: "Owner" } };
    return { enabled: false, path: null, starredPosts: [], nextCursor: null };
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.useRealTimers(); vi.restoreAllMocks(); });
async function mount() { render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard))))); await wait(); }
const colorsAsked = () => vi.mocked(request).mock.calls.flatMap(([path]) => new URL(path, "https://api.example").searchParams.getAll("color"));
const filter = () => within(screen.getByRole("group", { name: "Filter by color" }));
const click = async (element: HTMLElement) => { fireEvent.click(element); await wait(); };
const button = (name: string | RegExp) => screen.getByRole("button", { name });

it("offers twelve named swatches, and shows the chosen one as a removable chip", async () => {
  await mount();
  expect(filter().getAllByRole("button").map(swatch => swatch.getAttribute("aria-label")!.toLowerCase())).toEqual(colorBuckets); expect(colorBuckets).toHaveLength(12);
  await click(filter().getByRole("button", { name: "Orange" }));
  expect(colorsAsked()).toEqual(["orange"]); expect(filter().getByRole("button", { name: "Orange" }).getAttribute("aria-pressed")).toBe("true"); expect(screen.queryByRole("button", { name: "Open Note" })).toBeNull();
  await click(button("Remove color filter: Orange")); expect(button("Open Note")).toBeTruthy();
  await click(filter().getByRole("button", { name: "Teal" })); expect(screen.getByText(/Nothing with this color/)).toBeTruthy();
  await click(filter().getByRole("button", { name: "Teal" })); expect(screen.queryByRole("button", { name: /Remove color filter/ })).toBeNull();
});
it("waits until the custom picker rests before asking for its color", async () => {
  await mount(); const picker = screen.getByLabelText("Custom color");
  for (const value of ["#112233", "#445566", "#ff7a01"]) { fireEvent.change(picker, { target: { value } }); await wait(); }
  expect(colorsAsked()).toEqual([]); await wait(300); expect(colorsAsked()).toEqual(["#ff7a01"]); expect(button("Remove color filter: #ff7a01")).toBeTruthy();
});
it("keeps the filter while searching", async () => {
  await mount(); await click(filter().getByRole("button", { name: "Orange" }));
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "post" } }); await wait(350);
  expect(vi.mocked(request).mock.calls.at(-1)![0]).toMatch(/^\/content\/search\?.*color=orange/);
});
it("shows an item's colors in proportion, and filters the Library by the one clicked", async () => {
  await mount(); await click(filter().getByRole("button", { name: "Orange" })); await click(button("Open Poster"));
  const chips = within(screen.getByRole("group", { name: "Colors in the image" })).getAllByRole("button");
  expect(chips.map(chip => [chip.getAttribute("aria-label"), chip.style.flexGrow])).toEqual([["Find items with the color #ff7a00, 75% of this image", "75"], ["Find items with the color #1e3a8a, 25% of this image", "25"]]);
  const { violations } = await (async () => { vi.useRealTimers(); const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } }); vi.useFakeTimers(); return result; })();
  expect(violations.filter(found => found.impact === "serious" || found.impact === "critical").map(found => found.id)).toEqual([]);
  await click(chips[1]!); expect(screen.queryByTestId("content-detail")).toBeNull(); expect(button("Remove color filter: #1e3a8a")).toBeTruthy(); expect(colorsAsked().at(-1)).toBe("#1e3a8a");
});
it("makes only the colors that search can find clickable", async () => {
  const onPick = vi.fn();
  render(h(PaletteChips, { onPick, palette: [{ hex: "#ffffff", weight: 0.8 }, { hex: "#ff7a00", weight: 0.1 }, { hex: "#2563eb", weight: 0.0999 }, { hex: "#111111", weight: 0.02 }] }));
  expect(screen.getAllByRole("button").map(chip => chip.title)).toEqual(["#ffffff", "#ff7a00"]);
  const small = screen.getAllByTitle("Too small to search");
  expect(small.map(chip => chip.getAttribute("aria-label"))).toEqual(["#2563eb, 9% of this image. Too small to search", "#111111, 2% of this image. Too small to search"]);
  for (const chip of small) { expect(chip.tagName).toBe("SPAN"); expect(chip.tabIndex).toBe(-1); expect(chip.className).toContain("h-5"); fireEvent.click(chip); }
  expect(onPick).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole("button", { name: /#ff7a00/ })); expect(onPick).toHaveBeenCalledExactlyOnceWith("#ff7a00");
});
it("shows nothing about colors for an item without a palette", async () => {
  await mount(); await click(button("Open Note")); expect(screen.getByTestId("content-detail")).toBeTruthy(); expect(screen.queryByRole("group", { name: "Colors in the image" })).toBeNull();
});
it.each([
  ["color:orange", { words: "", color: "orange", unknown: false }], ["poster color:#FF7A00 print", { words: "poster print", color: "#ff7a00", unknown: false }],
  ["colour:Teal", { words: "", color: "teal", unknown: false }], ["color:", { words: "", color: null, unknown: true }], ["color:beige rug", { words: "rug", color: null, unknown: true }],
  ["watercolor:orange", { words: "watercolor:orange", color: null, unknown: false }], ["color theory", { words: "color theory", color: null, unknown: false }],
])("reads %j", (text, expected) => { expect(readColorQuery(text)).toEqual(expected); });
it.each([["color:orange", /^\/content\?color=orange&limit=8$/], ["color:#ff7a00 poster", /^\/content\/search\?color=%23ff7a00&limit=8&q=poster/]])("answers %j in the command palette with items only", async (text, path) => {
  await mount(); await click(button("Command palette")); await wait();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: text } }); await wait(350); await wait();
  expect(vi.mocked(request).mock.calls.at(-1)![0]).toMatch(path); expect(screen.getAllByRole("option").map(option => option.textContent!.trim())).toEqual(["Poster Note"]);
});
it("explains an unknown color in the command palette without searching for it", async () => {
  await mount(); await click(button("Command palette")); await wait(); vi.mocked(request).mockClear();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "color:bei" } }); await wait(350);
  expect(screen.getByText(/Type a color after "color:"/)).toBeTruthy(); expect(screen.queryAllByRole("option")).toEqual([]); expect(request).not.toHaveBeenCalled();
});
