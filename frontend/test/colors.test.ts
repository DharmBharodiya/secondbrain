import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, useEffect } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter, useLocation, useNavigate } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import PaletteChips from "../src/components/colors/PaletteChips";
import Dashboard from "../src/pages/Dashboard";
import { request } from "../src/api/client";
import { createQueryClient } from "../src/api/queryClient";
import { readColorQuery } from "../src/lib/colors";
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
let go: (steps: number) => Promise<void>;
let search = "";
function Address() { const navigate = useNavigate(), location = useLocation(); useEffect(() => { search = location.search; go = async steps => { act(() => { void navigate(steps); }); await wait(); }; }); return null; }
const address = () => search;
async function mount(path = "/dashboard") { render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, { initialEntries: [path] }, h(Address), h(Dashboard))))); await wait(); }
const colorsAsked = () => vi.mocked(request).mock.calls.flatMap(([path]) => new URL(path, "https://api.example").searchParams.getAll("color"));
const hexField = () => screen.getByRole("textbox", { name: "Hex color" });
const type = (value: string) => fireEvent.change(hexField(), { target: { value } });
const pick = async (hex: string) => { await click(button(/^Filter by color/)); type(hex); await wait(350); fireEvent.keyDown(hexField(), { key: "Escape" }); await wait(); };
const click = async (element: HTMLElement) => { fireEvent.click(element); await wait(); };
const button = (name: string | RegExp) => screen.getByRole("button", { name });

it("has a picker beside the search bar instead of preset swatches", async () => {
  await mount(); const row = screen.getByRole("searchbox").closest('[data-header-row="search"]') as HTMLElement;
  expect(within(row).getByRole("button", { name: "Filter by color" }).title).toBe("Filter by color");
  expect(row.querySelectorAll("[data-swatch]")).toHaveLength(1); expect(document.querySelectorAll("[data-swatch]")).toHaveLength(1); expect(screen.queryByRole("button", { name: "Orange" })).toBeNull();
});
it("applies a dragged color once it rests, and clears it from the popover", async () => {
  await mount(); await click(button("Filter by color"));
  // Each arrow key changes the color, as each movement of the pointer does.
  const hue = screen.getByRole("slider", { name: "Hue" });
  for (let i = 0; i < 4; i++) { fireEvent.keyDown(hue, { key: "ArrowRight", keyCode: 39, which: 39 }); await wait(100); }
  const last = (hexField() as HTMLInputElement).value; expect(last).toMatch(/^#[0-9a-f]{6}$/);
  expect(colorsAsked()).toEqual([]); await wait(300); expect(colorsAsked()).toEqual([last]);
  expect(button(`Filter by color: ${last}, change`)).toBeTruthy(); expect(button(`Remove color filter: ${last}`)).toBeTruthy(); expect(address()).toBe(`?color=${encodeURIComponent(last)}`);
  await click(button("Clear")); expect(screen.queryByRole("dialog")).toBeNull(); expect(address()).toBe(""); expect(button("Open Note")).toBeTruthy(); expect(document.activeElement).toBe(button("Filter by color"));
});
it("clears a color from its chip", async () => {
  await mount(); await pick("#1e3a8a"); await click(button("Remove color filter: #1e3a8a")); expect(address()).toBe(""); expect(button("Filter by color")).toBeTruthy();
});
it("keeps a color chosen just before closing", async () => {
  await mount(); await click(button("Filter by color")); type("#ff7a01"); fireEvent.keyDown(hexField(), { key: "Escape" }); await wait();
  expect(screen.queryByRole("dialog")).toBeNull(); expect(address()).toBe("?color=%23ff7a01"); await wait(400); expect(colorsAsked()).toEqual(["#ff7a01"]);
});
it.each(["{Enter}", " "])("opens with the key %j, and gives focus back after Escape", async key => {
  await mount(); vi.useRealTimers(); const user = userEvent.setup();
  button("Filter by color").focus(); await user.keyboard(key);
  const dialog = await screen.findByRole("dialog", { name: "Filter by color" }); await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  await user.keyboard("{Escape}"); expect(screen.queryByRole("dialog")).toBeNull(); await waitFor(() => expect(document.activeElement).toBe(button("Filter by color"))); expect(address()).toBe("");
});
it("closes when something else is clicked", async () => {
  await mount(); vi.useRealTimers(); const user = userEvent.setup();
  await user.click(button("Filter by color")); expect(await screen.findByRole("dialog")).toBeTruthy();
  await user.click(screen.getByRole("heading", { name: /Dashboard$/ })); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
it("checks the typed hex color", async () => {
  await mount(); await click(button("Filter by color"));
  for (const text of ["#ff7a0", "#gg7a00", "orange", "#ff7a0011"]) {
    type(text); await wait(350); fireEvent.keyDown(hexField(), { key: "Enter" });
    expect(screen.getByText("Use a color like #ff7a00.")).toBeTruthy(); expect(hexField().getAttribute("aria-invalid")).toBe("true");
  }
  expect(colorsAsked()).toEqual([]); expect(address()).toBe("");
  type("FF7A00"); expect(screen.queryByText(/Use a color like/)).toBeNull(); expect(hexField().getAttribute("aria-invalid")).toBe("false"); await wait(350); expect(address()).toBe("?color=%23ff7a00");
  // Three digits may be the start of six, so they wait for Enter.
  type("#0f0"); await wait(350); expect(address()).toBe("?color=%23ff7a00"); fireEvent.keyDown(hexField(), { key: "Enter" }); await wait(); expect(address()).toBe("?color=%2300ff00");
});
it("reads the color from the address, follows back and forward, and counts one visit to the picker as one step", async () => {
  await mount("/dashboard?color=orange&other=1"); expect(colorsAsked()).toEqual(["orange"]); expect(button("Filter by color: Orange, change")).toBeTruthy();
  await click(button("Filter by color: Orange, change")); type("#112233"); await wait(350); type("#445566"); await wait(350);
  fireEvent.keyDown(hexField(), { key: "Escape" }); await wait(); expect(address()).toBe("?color=%23445566&other=1");
  await go(-1); expect(address()).toBe("?color=orange&other=1"); expect(button("Remove color filter: Orange")).toBeTruthy(); await wait(400); expect(address()).toBe("?color=orange&other=1");
  await go(1); expect(button("Filter by color: #445566, change")).toBeTruthy();
});
it("ignores a color in the address that is not one", async () => {
  await mount("/dashboard?color=beige"); expect(colorsAsked()).toEqual([]); expect(button("Filter by color")).toBeTruthy(); expect(button("Open Note")).toBeTruthy();
});
it("opens the Library when a color is chosen in another view", async () => {
  await mount(); await click(screen.getAllByRole("button", { name: /^starred/ })[0]!); vi.mocked(request).mockClear();
  await pick("#ff7a00"); expect(colorsAsked()).toEqual(["#ff7a00"]); expect(button("Remove color filter: #ff7a00")).toBeTruthy(); expect(button("Open Poster")).toBeTruthy();
});
it("keeps the filter while searching", async () => {
  await mount(); await pick("#ff7a00");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "post" } }); await wait(350);
  expect(vi.mocked(request).mock.calls.at(-1)![0]).toMatch(/^\/content\/search\?.*color=%23ff7a00/);
});
it("keeps the filter after an item is deleted", async () => {
  await mount("/dashboard?color=orange"); await click(button("Open Poster")); vi.spyOn(window, "confirm").mockReturnValue(true);
  await click(within(screen.getByTestId("content-detail")).getByRole("button", { name: /delete/i }));
  expect(vi.mocked(request).mock.calls.some(([, options]) => (options as { method?: string } | undefined)?.method === "DELETE")).toBe(true);
  expect(screen.queryByTestId("content-detail")).toBeNull(); expect(address()).toBe("?color=orange");
});
it("shows an item's colors in proportion, and filters the Library by the one clicked", async () => {
  await mount("/dashboard?color=orange"); await click(button("Open Poster"));
  const chips = within(screen.getByRole("group", { name: "Colors in the image" })).getAllByRole("button");
  expect(chips.map(chip => [chip.getAttribute("aria-label"), chip.style.flexGrow])).toEqual([["Find items with the color #ff7a00, 75% of this image", "75"], ["Find items with the color #1e3a8a, 25% of this image", "25"]]);
  const { violations } = await (async () => { vi.useRealTimers(); const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } }); vi.useFakeTimers(); return result; })();
  expect(violations.filter(found => found.impact === "serious" || found.impact === "critical").map(found => found.id)).toEqual([]);
  await click(chips[1]!); expect(screen.queryByTestId("content-detail")).toBeNull(); expect(button("Remove color filter: #1e3a8a")).toBeTruthy(); expect(colorsAsked().at(-1)).toBe("#1e3a8a"); expect(address()).toBe("?color=%231e3a8a");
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
