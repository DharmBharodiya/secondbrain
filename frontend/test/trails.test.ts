import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
// Loaded up front: a first import inside a test would count against its timeout.
import "../src/components/trails/TrailsView";
import "../src/components/trails/AddItems";
import "../src/components/ui/Markdown";
import { ApiError, request } from "../src/api/client";
import { createQueryClient } from "../src/api/queryClient";
import type { Trail, TrailStepInput } from "../../backend/src/shared/trails";
import { afterDelay } from "./delay";
import { fill } from "./fill";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
for (const name of ["IntersectionObserver", "ResizeObserver"]) vi.stubGlobal(name, class { observe() {} unobserve() {} disconnect() {} });
// Most of these go through the whole dashboard and wait for the editor to save, which is slow on a busy machine.
vi.setConfig({ testTimeout: 15000 });

const at = "2026-01-01T12:00:00.000Z";
const make = (id: string, sharing: "public" | "private" = "public") => ({ _id: id, title: id, type: "note", link: "", notes: `Notes of ${id}`, tags: [], imageUrl: "", sharing, createdAt: at, updatedAt: at });
interface Stored { id: string; title: string; description: string; visibility: "public" | "private"; steps: TrailStepInput[] }
let client: QueryClient, items: ReturnType<typeof make>[], trails: Stored[], gate: ((path: string, method: string) => Promise<void> | void) | undefined;
// A small server with the rules of the real one, so that what a test sees was really saved.
const view = ({ steps, ...trail }: Stored): Trail => {
  const known = steps.flatMap(step => {
    const item = items.find(({ _id }) => _id === step.contentId);
    return item ? [{ ...step, sharing: item.sharing, item: { id: item._id, displayTitle: item.title, type: item.type, thumbnail: "", siteName: "", link: "" } }] : [];
  });
  return { ...trail, slug: `slug-${trail.id}`, createdAt: at, updatedAt: at, publishedAt: trail.visibility === "public" ? at : null, stepCount: known.length, steps: known };
};
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  Element.prototype.scrollIntoView = vi.fn(); // Missing in jsdom.
  localStorage.setItem("token", "synthetic"); client = createQueryClient(); gate = undefined;
  items = [make("Flour"), make("Starter"), make("Oven"), make("Secret", "private")];
  trails = [{ id: "t1", title: "Bread", description: "About **bread**", visibility: "private", steps: ["Flour", "Starter", "Oven"].map(contentId => ({ contentId, note: `On ${contentId}` })) }];
  vi.mocked(request).mockReset().mockImplementation(async (path, options) => {
    const url = new URL(path, "https://api.example"), method = options?.method ?? "GET", [, root, id, action] = url.pathname.split("/");
    await gate?.(url.pathname, method);
    const body = typeof options?.body === "string" ? JSON.parse(options.body) : {};
    if (root === "trails") {
      if (!id && method === "POST") { trails.push({ id: `t${trails.length + 1}`, title: body.title, description: "", visibility: "private", steps: body.steps ?? [] }); return { trail: view(trails.at(-1)!) }; }
      if (!id) return { trails: trails.map(trail => ({ ...view(trail), steps: undefined, description: undefined })) };
      const trail = trails.find(trail => trail.id === id);
      if (!trail) throw new ApiError(404, "not_found", "Trail not found.");
      if (method === "DELETE") { trails = trails.filter(other => other !== trail); return { message: "Trail deleted." }; }
      if (method === "PATCH") Object.assign(trail, body);
      if (action === "steps") {
        const unknown = (body.steps as TrailStepInput[]).map(step => step.contentId).filter(contentId => !items.some(item => item._id === contentId));
        if (unknown.length) throw new ApiError(400, "unknown_items", "Some of these items are not in your archive.", unknown);
        trail.steps = body.steps;
      }
      if (action === "visibility") {
        if (body.visibility === "public") {
          const hidden = view(trail).steps.filter(step => step.sharing === "private");
          if (hidden.some(step => !body.makePublic.includes(step.contentId))) throw new ApiError(409, "private_items", "Server: some items are private.", hidden.map(step => step.item));
          items = items.map(item => hidden.some(step => step.contentId === item._id) ? { ...item, sharing: "public" } : item);
        }
        trail.visibility = body.visibility;
      }
      return { trail: view(trail) };
    }
    if (root === "user") return { user: { username: "Owner", revisitEnabled: false, revisitPerDay: 5, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone } };
    if (root === "revisit") return { enabled: false, date: "2026-01-01", entries: [], remaining: 0, nextListAt: "2126-01-01T00:00:00Z" };
    if (path === "/content/inbox/count") return { count: 0 };
    if (id === "search") return { searchResults: items.filter(item => item.title.toLowerCase().includes(url.searchParams.get("q")!.toLowerCase())), nextCursor: null, starredIds: [] };
    if (action === "opened") return { message: "ok", lastOpenedAt: at, openCount: 1 };
    if (action === "echoes") return { status: "ready", echoes: [] };
    if (root === "content") return { contents: items, nextCursor: null, starredIds: [] };
    if (root === "star") return { starredPosts: [], nextCursor: null };
    return { enabled: false, path: null };
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.restoreAllMocks(); });

const mount = () => { render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard))))); return userEvent.setup(); };
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const openList = async () => { const user = mount(); await user.click(button("Trails")); await screen.findByRole("region", { name: "Trails" }); return user; };
const openEditor = async (title = "Bread") => { const user = await openList(); await user.click(await screen.findByRole("button", { name: title })); await screen.findByRole("textbox", { name: "Title" }); return user; };
const shown = () => within(screen.getByRole("list", { name: "Steps in order" })).queryAllByRole("heading").map(heading => heading.textContent);
const stored = () => trails[0]!.steps.map(step => step.contentId);
const calls = (path: string, method: string) => vi.mocked(request).mock.calls.filter(([called, options]) => called === path && (options?.method ?? "GET") === method);
const announced = () => screen.getByTestId("step-message").textContent;
const violations = async () => (await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id);
const saved = () => waitFor(() => expect(screen.getByTestId("save-status").textContent).toBe("All changes saved"), { timeout: 3000 });

it("lists trails with their step count, visibility and date", async () => {
  trails.push({ id: "t2", title: "Talks", description: "", visibility: "public", steps: [{ contentId: "Oven", note: "" }] });
  await openList(); const rows = within(await screen.findByRole("region", { name: "Trails" })); await rows.findByText("Bread");
  expect(rows.getAllByRole("listitem").map(row => row.textContent)).toEqual(["BreadPrivate3 itemsUpdated: Jan 1, 2026", "TalksPublic1 itemUpdated: Jan 1, 2026"]);
  expect(button("Trails").getAttribute("aria-pressed")).toBe("true");
});
it("has no serious axe violations in the list", async () => { await openList(); await screen.findByRole("button", { name: "Bread" }); expect(await violations()).toEqual([]); });
it("is in the mobile menu, which closes when it is chosen", async () => {
  const user = mount(); await user.click(button("Open menu"));
  await user.click(within(await screen.findByRole("dialog", { name: "Navigation" })).getByRole("button", { name: "Trails" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull()); expect(await screen.findByRole("region", { name: "Trails" })).toBeTruthy();
  await user.click(button("Inbox")); expect(screen.queryByRole("region", { name: "Trails" })).toBeNull();
});
it("creates a trail and opens it", async () => {
  trails = []; const user = await openList(); expect(await screen.findByText("No trails yet")).toBeTruthy();
  await user.click(button("New trail")); await fill(user, screen.getByRole("textbox", { name: "Title of the new trail" }), "  Pasta "); await user.click(button("Create"));
  expect(await screen.findByRole("heading", { name: "Pasta" })).toBe(document.activeElement); expect(trails[0]).toMatchObject({ title: "Pasta", steps: [] });
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /Anyone with the link/ }).disabled).toBe(true);
  await user.click(button("Back to trails")); expect(await screen.findByRole("button", { name: "Pasta" })).toBeTruthy(); expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Trails" }));
});
it("offers a retry when the list or a trail fails to load", async () => {
  client.setDefaultOptions({ queries: { retry: false } }); let broken = true; gate = path => { if (broken && path.startsWith("/trails")) throw new Error("offline"); };
  const user = await openList(); const alert = await screen.findByText(/Unable to load your trails/); broken = false; await user.click(within(alert).getByRole("button", { name: "Retry" }));
  const open = await screen.findByRole("button", { name: "Bread" }); broken = true; await user.click(open);
  const failed = await screen.findByText(/Unable to load this trail/); broken = false; await user.click(within(failed).getByRole("button", { name: "Retry" })); expect(await screen.findByRole("textbox", { name: "Title" })).toBeTruthy();
});

it("has no serious axe violations in the editor", async () => { await openEditor(); expect(await violations()).toEqual([]); });
it("saves the description, but never an empty title", async () => {
  const user = await openEditor();
  const description = screen.getByRole("textbox", { name: "Description (Markdown)" });
  await user.clear(screen.getByRole("textbox", { name: "Title" })); expect(screen.getByText(/A trail needs a title/)).toBeTruthy();
  await user.clear(description); await fill(user, description, "Hi **there**");
  await saved(); expect(trails[0]!.title).toBe("Bread"); expect(trails[0]!.description).toBe("Hi **there**");
});
it("saves the title as it changes", async () => {
  const user = await openEditor(); await user.clear(screen.getByRole("textbox", { name: "Title" }));
  await fill(user, screen.getByRole("textbox", { name: "Title" }), "Sourdough"); await saved(); expect(trails[0]!.title).toBe("Sourdough");
});
it("previews Markdown without raw HTML, images or script links", async () => {
  trails[0]!.description = "Hi **there** <b onclick='x'>raw</b> ![x](https://tracker.example/a.png) [bad](javascript:alert(1)) [good](https://example.com)";
  const user = await openEditor();
  await user.click(button("Preview")); const preview = await screen.findByRole("region", { name: "Description preview" });
  await waitFor(() => expect(preview.querySelector("strong")?.textContent).toBe("there")); expect(preview.querySelector("b, img, [onclick]")).toBeNull();
  expect([...preview.querySelectorAll("a")].map(link => link.getAttribute("href"))).toEqual(["", "https://example.com"]);
});
it("saves notes, and does not lose them when the editor is closed at once", async () => {
  const user = await openEditor(); const note = screen.getByRole("textbox", { name: /Note for Starter/ });
  await user.clear(note); await fill(user, note, "Feed it daily"); expect(calls("/trails/t1/steps", "PUT")).toHaveLength(0);
  await user.click(button("Back to trails")); await waitFor(() => expect(trails[0]!.steps[1]).toEqual({ contentId: "Starter", note: "Feed it daily" }));
  expect(calls("/trails/t1/steps", "PUT")).toHaveLength(1);
});
it("moves steps with buttons, keeps the focus and announces the new position", async () => {
  const user = await openEditor(); expect(shown()).toEqual(["Step 1. Flour", "Step 2. Starter", "Step 3. Oven"]);
  await user.click(button("Move up: Oven")); expect(shown()).toEqual(["Step 1. Flour", "Step 2. Oven", "Step 3. Starter"]); expect(announced()).toBe("Oven moved to position 2 of 3.");
  expect(document.activeElement).toBe(button("Move up: Oven")); await user.keyboard("{Enter}"); expect(announced()).toBe("Oven moved to position 1 of 3.");
  // At the top the button stays focused but does nothing more.
  expect(document.activeElement).toBe(button("Move up: Oven")); expect(button("Move up: Oven").getAttribute("aria-disabled")).toBe("true"); await user.keyboard("{Enter}");
  await user.click(button("Move down: Flour")); await saved(); expect(stored()).toEqual(["Oven", "Starter", "Flour"]);
  expect(trails[0]!.steps.map(step => step.note)).toEqual(["On Oven", "On Starter", "On Flour"]);
});
// jsdom has no layout, so give every step a 100px row in its current order.
const layOut = () => vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
  const row = this.closest("[data-step]"), index = row ? [...row.parentElement!.children].indexOf(row) : 0;
  return new DOMRect(0, index * 100, 300, row ? 90 : 1000);
});
it("reorders by dragging with the keyboard, with announcements", async () => {
  const user = await openEditor(); layOut();
  const handle = button("Drag to reorder: Flour"), status = () => [...document.querySelectorAll('[id^="DndLiveRegion"]')].map(node => node.textContent).join("");
  handle.focus(); await user.keyboard(" "); await waitFor(() => expect(status()).toContain("Flour"));
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  await user.keyboard("{ArrowDown}"); await waitFor(() => expect(status()).toBe("Flour is over position 2 of 3.")); await user.keyboard(" ");
  await waitFor(() => expect(shown()).toEqual(["Step 1. Starter", "Step 2. Flour", "Step 3. Oven"])); await saved(); expect(stored()).toEqual(["Starter", "Flour", "Oven"]);
});
it("reorders by dragging with a pointer", async () => {
  await openEditor(); layOut(); const handle = button("Drag to reorder: Oven");
  const at = (clientY: number) => ({ clientX: 20, clientY, button: 0, isPrimary: true, bubbles: true });
  await act(async () => { fireEvent.pointerDown(handle, at(240)); });
  for (const y of [220, 120, 20]) await act(async () => { fireEvent.pointerMove(document, at(y)); await new Promise(resolve => setTimeout(resolve, 20)); });
  await act(async () => { fireEvent.pointerUp(document, at(20)); });
  await waitFor(() => expect(shown()).toEqual(["Step 1. Oven", "Step 2. Flour", "Step 3. Starter"])); await saved(); expect(stored()).toEqual(["Oven", "Flour", "Starter"]);
});
it("removes a step, and Undo brings it back with its note", async () => {
  const user = await openEditor(); await user.click(button("Remove from trail: Starter"));
  expect(shown()).toEqual(["Step 1. Flour", "Step 2. Oven"]); expect(announced()).toBe("Starter removed."); await saved(); expect(stored()).toEqual(["Flour", "Oven"]);
  expect(document.activeElement).toBe(button("Undo")); await user.keyboard("{Enter}"); expect(document.activeElement).toBe(button("Remove from trail: Starter"));
  await saved(); expect(trails[0]!.steps[1]).toEqual({ contentId: "Starter", note: "On Starter" });
});
it("adds several items found with different searches, but none twice", async () => {
  trails[0]!.steps = [{ contentId: "Oven", note: "Kept" }]; const user = await openEditor(); await user.click(button("Add items"));
  const dialog = within(await screen.findByRole("dialog", { name: "Add items" })); const search = await dialog.findByRole("searchbox", { name: "Search your archive for items" });
  const oven = await dialog.findByRole<HTMLInputElement>("checkbox", { name: /Oven/ }); expect([oven.checked, oven.disabled]).toEqual([true, true]);
  await user.click(dialog.getByRole("checkbox", { name: /Starter/ })); await afterDelay(300, () => fireEvent.change(search, { target: { value: "secr" } }));
  await user.click(await dialog.findByRole("checkbox", { name: /Secret/ })); await waitFor(() => expect(dialog.queryByRole("checkbox", { name: /Starter/ })).toBeNull()); expect(dialog.getByRole("status").textContent).toBe("2 items chosen");
  await user.click(search); await user.keyboard("{Enter}"); expect(dialog.getByRole("status")).toBeTruthy(); // Enter only searches.
  await user.click(dialog.getByRole("button", { name: "Add 2 items" })); await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(shown()).toEqual(["Step 1. Oven", "Step 2. Starter", "Step 3. Secret"]); await saved();
  expect(trails[0]!.steps).toEqual([{ contentId: "Oven", note: "Kept" }, { contentId: "Starter", note: "" }, { contentId: "Secret", note: "" }]);
});
it("has no serious axe violations while choosing items", async () => {
  const user = await openEditor(); await user.click(button("Add items")); await within(await screen.findByRole("dialog", { name: "Add items" })).findByRole("checkbox", { name: /Oven/ });
  expect(await violations()).toEqual([]);
});
it("keeps unsaved changes when saving fails, and saves them again on request", async () => {
  const user = await openEditor(); gate = (_path, method) => { if (method === "PUT") throw new ApiError(500, "internal", "Server error."); };
  await user.click(button("Move up: Oven")); expect((await screen.findByRole("alert", {}, { timeout: 3000 })).textContent).toContain("Your last changes are not saved. Server error.");
  expect(shown()[1]).toBe("Step 2. Oven"); gate = undefined; await user.click(button("Save again")); await saved(); expect(stored()).toEqual(["Flour", "Oven", "Starter"]);
});
it("drops items deleted elsewhere and saves the rest", async () => {
  const user = await openEditor(); items = items.filter(item => item._id !== "Starter"); await user.click(button("Move up: Oven")); await saved();
  expect(shown()).toEqual(["Step 1. Flour", "Step 2. Oven"]); expect(stored()).toEqual(["Flour", "Oven"]); expect(screen.getByText(/no longer in your archive/)).toBeTruthy();
});
it("saves edits made during a request, one request at a time", async () => {
  const user = await openEditor(); let release = () => {}, running = 0, most = 0;
  gate = async (_path, method) => { if (method !== "PUT") return; most = Math.max(most, ++running); await new Promise<void>(resolve => { release = resolve; }); running--; };
  await user.click(button("Move up: Oven")); await waitFor(() => expect(running).toBe(1), { timeout: 3000 }); await user.click(button("Move up: Oven"));
  release(); await waitFor(() => expect(calls("/trails/t1/steps", "PUT")).toHaveLength(2)); expect(shown()[0]).toBe("Step 1. Oven"); await waitFor(() => expect(running).toBe(1)); release();
  await saved(); expect(stored()).toEqual(["Oven", "Flour", "Starter"]); expect(most).toBe(1);
});
it("deletes a trail after a confirmation", async () => {
  const user = await openEditor(); await user.click(button("Delete this trail")); const dialog = within(await screen.findByRole("dialog", { name: "Delete trail" }));
  expect(trails).toHaveLength(1); await user.click(dialog.getByRole("button", { name: "Delete trail" })); expect(await screen.findByText("No trails yet")).toBeTruthy(); expect(trails).toEqual([]);
});

const toggle = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Anyone with the link can see this trail" });
it("publishes what is on screen, copies the link and unpublishes", async () => {
  const user = await openEditor(); const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  await user.click(button("Move up: Oven")); await user.click(toggle()); await screen.findByText("Published."); expect(stored()).toEqual(["Flour", "Oven", "Starter"]); expect(toggle().checked).toBe(true);
  const url = `${window.location.origin}/t/slug-t1`; expect(screen.getByRole("link", { name: url }).getAttribute("href")).toBe(url);
  await user.click(button("Copy link")); expect(write).toHaveBeenCalledWith(url); expect(await screen.findByText("Link copied.")).toBeTruthy(); expect(await violations()).toEqual([]);
  await user.click(toggle()); await screen.findByText("This trail is private again."); expect(trails[0]!.visibility).toBe("private"); expect(screen.queryByRole("link", { name: url })).toBeNull();
});
const withSecret = async (): Promise<UserEvent> => { trails[0]!.steps.push({ contentId: "Secret", note: "" }); const user = await openEditor(); expect(screen.getByText(/^1 item is private\./)).toBeTruthy(); return user; };
it("asks before making private items public, and lists them", async () => {
  const user = await withSecret(); await user.click(toggle()); const dialog = () => within(screen.getByRole("dialog", { name: "Make items public" }));
  expect(dialog().getAllByRole("listitem").map(item => item.textContent)).toEqual(["Secret"]); expect(await violations()).toEqual([]);
  await user.click(dialog().getByRole("button", { name: "Cancel" })); expect(calls("/trails/t1/visibility", "PUT")).toHaveLength(0); expect(items[3]!.sharing).toBe("private"); expect(toggle().checked).toBe(false);
  await user.click(button("Make it public")); await user.click(dialog().getByRole("button", { name: "Make public and publish" }));
  await screen.findByText("Published."); expect(items[3]!.sharing).toBe("public"); expect(trails[0]!.visibility).toBe("public"); expect(screen.queryByText(/is private\./)).toBeNull();
  expect(JSON.parse(calls("/trails/t1/visibility", "PUT")[0]![1]!.body as string)).toEqual({ visibility: "public", makePublic: ["Secret"] });
});
it("publishes nothing the user did not confirm when an item became private elsewhere", async () => {
  const user = await openEditor(); items[0]!.sharing = "private"; await user.click(toggle());
  expect((await screen.findByRole("alert")).textContent).toBe("Server: some items are private."); expect(trails[0]!.visibility).toBe("private"); expect(items[0]!.sharing).toBe("private");
  expect(await screen.findByText(/^1 item is private\./)).toBeTruthy();
});
it("says what visitors do not see once a trail is public", async () => {
  trails[0]!.visibility = "public"; await withSecret(); expect(screen.getByText("1 item is private. Visitors don't see it.")).toBeTruthy();
});

it("adds an item to an existing or a new trail from its details", async () => {
  const user = mount(); await user.click(await screen.findByRole("button", { name: "Open Secret" })); await user.click(button("Add to trail"));
  const dialog = within(await screen.findByRole("dialog", { name: "Add to trail" })); const choose = await dialog.findByRole<HTMLSelectElement>("combobox", { name: "Trail" });
  expect([...choose.options].map(option => option.text)).toEqual(["Bread (3 items)", "New trail..."]); expect(await violations()).toEqual([]);
  await user.click(dialog.getByRole("button", { name: "Add" })); expect(await dialog.findByText("Added to Bread.")).toBeTruthy(); expect(trails[0]!.steps.at(-1)).toEqual({ contentId: "Secret", note: "" }); expect(trails[0]!.steps[0]!.note).toBe("On Flour");
  await user.click(dialog.getByRole("button", { name: "Add" })); expect(await dialog.findByText("This is already in Bread.")).toBeTruthy(); expect(trails[0]!.steps).toHaveLength(4);
  await user.selectOptions(choose, "New trail..."); await fill(user, dialog.getByRole("textbox", { name: "Title of the new trail" }), "Mysteries"); await user.click(dialog.getByRole("button", { name: "Add" }));
  expect(await dialog.findByText("Added to Mysteries.")).toBeTruthy(); expect(trails[1]).toMatchObject({ title: "Mysteries", steps: [{ contentId: "Secret", note: "" }] });
});
