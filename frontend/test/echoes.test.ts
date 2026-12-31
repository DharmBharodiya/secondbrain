import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import EchoStrip from "../src/components/echoes/EchoStrip";
import { ApiError, request } from "../src/api/client";
import { createQueryClient } from "../src/api/queryClient";
import type { EchoesResponse } from "../../backend/src/shared/echoes";
import { fill } from "./fill";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });

const item = (id: string) => ({ _id: id, title: `Title ${id}`, type: "note", link: "", notes: `Notes of ${id}`, tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" });
const echo = (id: string, reason = "Similar topic") => ({ item: { id, displayTitle: `Title ${id}`, type: "note", thumbnail: "", siteName: "", link: "" }, similarity: "related" as const, reason });
const ready = (...ids: string[]): EchoesResponse => ({ status: "ready", echoes: ids.map(id => echo(id)) });
const pending: EchoesResponse = { status: "pending", echoes: [] };
let client: QueryClient;
let echoes: (id: string) => EchoesResponse | Promise<EchoesResponse>;
let dismissal: (path: string) => Promise<unknown>;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  localStorage.setItem("token", "synthetic"); client = createQueryClient();
  echoes = () => ready("a", "b", "c"); dismissal = async () => ({ message: "ok" });
  vi.mocked(request).mockReset().mockImplementation(async (path, options) => {
    const [, root, id, action, , last] = path.split("/");
    if (last === "dismiss") return dismissal(path);
    if (action === "echoes") return echoes(id);
    if (path === "/content" && options?.method === "POST") return { message: "Content added.", contentId: "new" };
    if (action === "opened") return { message: "ok", lastOpenedAt: "2026-01-02T00:00:00Z", openCount: 1 };
    if (options?.method === "DELETE") return { message: "ok" };
    if (root === "content" && id === "gone") throw new ApiError(404, "not_found", "Content not found.");
    if (root === "content" && id && !id.includes("?") && id !== "inbox") return { content: item(id) };
    if (root === "user") return { user: { username: "Owner" } };
    if (root.startsWith("star")) return { starredPosts: [], nextCursor: null };
    return { contents: [item("listed")], nextCursor: null, enabled: false, path: null, count: 0 };
  });
});
afterEach(() => { vi.useRealTimers(); cleanup(); client.clear(); localStorage.clear(); vi.restoreAllMocks(); });

const wrap = (element: React.ReactElement) => render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element))));
const asked = (id = "new") => vi.mocked(request).mock.calls.filter(([path]) => path === `/content/${id}/echoes`).length;
const strip = () => screen.queryByRole("region", { name: "Echoes" });
const findStrip = () => screen.findByRole("region", { name: "Echoes" });
const related = () => screen.queryByRole("region", { name: "Related in your archive" });
const cards = (region: HTMLElement) => within(region).queryAllByRole("listitem").map(card => within(card).getAllByRole("button")[0].textContent);
const notRelated = (id: string) => screen.getByRole("button", { name: `Not related: Title ${id}` });
const onOpenItem = vi.fn(async () => {}), onClose = vi.fn();
const mountStrip = () => wrap(h(EchoStrip, { contentId: "new", onOpenItem, onClose }));
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function capture() {
  wrap(h(Dashboard)); const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Add content" }));
  await fill(user, await screen.findByLabelText("Paste a link or write a note"), "A new note");
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  return user;
}

it("shows a strip after a save, announces it politely and leaves the page usable", async () => {
  echoes = () => ({ status: "ready", echoes: [echo("a", "Both tagged bread"), echo("b")] });
  await capture(); const region = await findStrip();
  expect(within(region).getByRole("heading").textContent).toBe("Echoes - 2 things you saved that feel related");
  expect(cards(region)).toEqual(["Title a Both tagged bread", "Title b Similar topic"]);
  expect(document.querySelector('p[aria-live="polite"]')?.textContent).toBe("Echoes - 2 things you saved that feel related");
  expect(screen.queryByRole("dialog")).toBeNull(); expect(region.contains(document.activeElement)).toBe(false);
});
it("has no serious axe violations with the strip on screen", async () => {
  echoes = () => ready("a", "b"); await capture(); await findStrip();
  expect((await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations.filter(v => v.impact === "serious" || v.impact === "critical")).toEqual([]);
});
it("asks every 3 seconds while pending, and stops when ready", async () => {
  vi.useFakeTimers(); echoes = () => pending;
  mountStrip(); await wait(0); expect(asked()).toBe(1);
  await wait(3000); await wait(3000); expect(asked()).toBe(3); expect(strip()).toBeNull();
  echoes = () => ready("a"); await wait(3000); await wait(10);
  expect(within(strip()!).getByRole("heading").textContent).toBe("Echoes - 1 thing you saved that feels related");
  await wait(20000); expect(asked()).toBe(4);
});
it("gives up after 30 seconds and shows nothing", async () => {
  vi.useFakeTimers(); echoes = () => pending;
  mountStrip(); for (let i = 0; i < 40; i++) await wait(1000);
  const total = asked(); expect(total).toBeGreaterThanOrEqual(10); expect(total).toBeLessThanOrEqual(11);
  await wait(60000); expect(asked()).toBe(total); expect(strip()).toBeNull();
});
it("keeps trying after a network failure, but not after the API refuses", async () => {
  vi.useFakeTimers(); echoes = () => { throw new ApiError(0, "network_error", "Offline"); };
  mountStrip(); await wait(0); echoes = () => ready("a"); await wait(3000); await wait(10); expect(cards(strip()!)).toHaveLength(1);
  cleanup(); client.clear(); vi.mocked(request).mockClear();
  echoes = () => { throw new ApiError(429, "rate_limited", "Slow down"); };
  mountStrip(); await wait(20000); expect(asked()).toBe(1); expect(strip()).toBeNull(); expect(screen.queryByRole("alert")).toBeNull();
});
it.each([["no echoes", ready()], ["AI features off", { status: "unavailable", echoes: [] } as EchoesResponse]])("shows nothing with %s, after a save or in the details", async (_name, response) => {
  echoes = () => response; const user = await capture();
  await waitFor(() => expect(asked()).toBe(1)); await act(async () => {});
  expect(strip()).toBeNull(); expect(document.querySelector('p[aria-live="polite"]')?.textContent).toBe("");
  await user.click(await screen.findByRole("button", { name: "Open Title listed" }));
  await waitFor(() => expect(asked("listed")).toBe(1)); await act(async () => {});
  expect(screen.getByTestId("content-detail")).toBeTruthy(); expect(related()).toBeNull(); expect(asked()).toBe(1);
});
it("dismisses at once, moves focus to a neighbour and hides the strip after the last one", async () => {
  echoes = () => ready("a", "b"); const user = await capture(); const region = await findStrip();
  let release = () => {}; dismissal = () => new Promise(resolve => { release = () => resolve({ message: "ok" }); });
  notRelated("a").focus(); await user.keyboard("{Enter}");
  await waitFor(() => expect(cards(region)).toEqual(["Title b Similar topic"]));
  expect(document.activeElement).toBe(notRelated("b"));
  expect(request).toHaveBeenCalledWith("/content/new/echoes/a/dismiss", { token: expect.any(String), method: "POST" });
  await act(async () => release()); expect(cards(region)).toHaveLength(1);
  dismissal = async () => ({ message: "ok" }); await user.click(notRelated("b"));
  await waitFor(() => expect(strip()).toBeNull());
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add content" }));
});
it("puts back only the card whose dismissal failed, in its place, and says so", async () => {
  mountStrip(); const user = userEvent.setup(); const region = await findStrip();
  let fail = () => {};
  dismissal = path => path.includes("/a/") ? new Promise((_, reject) => { fail = () => reject(new ApiError(500, "internal", "Server error.")); }) : Promise.resolve({ message: "ok" });
  await user.click(notRelated("a")); await user.click(notRelated("c"));
  await waitFor(() => expect(cards(region)).toEqual(["Title b Similar topic"]));
  await act(async () => fail());
  await waitFor(() => expect(cards(region)).toEqual(["Title a Similar topic", "Title b Similar topic"]));
  expect(screen.getByRole("alert").textContent).toBe("Unable to save that. Try again.");
  dismissal = async () => ({ message: "ok" }); await user.click(notRelated("a"));
  await waitFor(() => expect(cards(region)).toHaveLength(1)); expect(screen.queryByRole("alert")).toBeNull();
});
it("brings the strip back if dismissing its only card fails", async () => {
  echoes = () => ready("a"); mountStrip(); await findStrip();
  dismissal = async () => { throw new ApiError(0, "network_error", "Offline"); };
  await userEvent.setup().click(notRelated("a"));
  expect((await screen.findByRole("alert")).textContent).toContain("Unable to save that"); expect(cards(strip()!)).toHaveLength(1);
});
it("opens an echo's details, and reports one that was deleted", async () => {
  echoes = id => id === "new" ? ready("a", "gone") : ready(); const user = await capture(); const region = await findStrip();
  await user.click(within(region).getByRole("button", { name: /^Title gone/ }));
  expect((await within(region).findByRole("alert")).textContent).toBe("This item has been deleted.");
  await user.click(within(region).getByRole("button", { name: /^Title a/ }));
  expect((await screen.findByTestId("content-detail")).textContent).toContain("Notes of a");
  expect(within(region).queryByRole("alert")).toBeNull();
});
it("closes without dismissing anything", async () => {
});
it("closes the strip without dismissing anything, and returns the focus", async () => {
  echoes = () => ready("a", "b"); const user = await capture(); await findStrip();
  await user.click(screen.getByRole("button", { name: "Close echoes" }));
  expect(strip()).toBeNull(); expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add content" }));
  expect(vi.mocked(request).mock.calls.some(([path]) => path.endsWith("/dismiss"))).toBe(false);
});
it("shows related items in the details, opens them there, and hides a dismissed pair from both sides", async () => {
  echoes = id => id === "listed" ? ready("a") : ready("listed", "b");
  wrap(h(Dashboard)); const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Open Title listed" }));
  await waitFor(() => expect(cards(related()!)).toEqual(["Title a Similar topic"]));
  await user.click(within(related()!).getByRole("button", { name: /^Title a/ }));
  await waitFor(() => expect(screen.getByTestId("content-detail").textContent).toContain("Notes of a"));
  await waitFor(() => expect(cards(related()!)).toEqual(["Title listed Similar topic", "Title b Similar topic"]));
  expect((await axe.run(screen.getByRole("dialog"), { rules: { "color-contrast": { enabled: false } } })).violations).toEqual([]);
  await user.click(notRelated("listed"));
  await waitFor(() => expect(cards(related()!)).toEqual(["Title b Similar topic"]));
  await waitFor(() => expect(client.getQueryData<EchoesResponse>(["echoes", "synthetic", "listed"])?.echoes).toEqual([]));
});
it("removes an item from the strip when it is deleted", async () => {
  echoes = id => id === "new" ? ready("a", "b") : ready(); const user = await capture(); const region = await findStrip();
  await user.click(within(region).getByRole("button", { name: /^Title a/ }));
  await user.click(await screen.findByRole("button", { name: "Delete content" }));
  await waitFor(() => expect(cards(region)).toEqual(["Title b Similar topic"]));
});
