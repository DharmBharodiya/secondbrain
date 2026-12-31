import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import { ApiError, request } from "../src/api/client";
import { createQueryClient } from "../src/api/queryClient";
import { fill } from "./fill";
import "../src/components/palette/CommandPalette";
import "../src/components/ask/AskPanel";
import "../src/components/Settings";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
Element.prototype.scrollIntoView = () => {};

const cited = (id: string, extra: object = {}) => ({ id, displayTitle: `Title ${id}`, type: "article", thumbnail: "", siteName: "", link: "", ...extra });
const loaf = cited("loaf", { displayTitle: "Sourdough loaf", siteName: "Crumb", thumbnail: "https://img.example/a.png", link: "https://crumb.example/loaf" });
const note = cited("note", { displayTitle: "Oven note", type: "note" });
const answer = (extra: object = {}) => ({ answer: "It is **75%** [1]. Bake it hot [2][1].", confidence: "high", conversationId: "c1", citations: [{ n: 1, item: loaf, quote: "75% hydration" }, { n: 2, item: note }], ...extra });
const refusal = answer({ answer: "I couldn't find this in your saved items.", confidence: "none", citations: [] });
const summary = (id: string) => ({ id, title: `About ${id}`, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-02T00:00:00Z" });
let client: QueryClient;
let reply: (body: { question: string; conversationId?: string }, signal: AbortSignal) => Promise<unknown>;
let conversations: ReturnType<typeof summary>[];
const calls = (path: string, method?: string) => vi.mocked(request).mock.calls.filter(([url, options]) => url === path && options?.method === method);
const asked = () => calls("/ask", "POST").map(([, options]) => JSON.parse(String(options!.body)));

beforeEach(() => {
  localStorage.setItem("token", "synthetic"); client = createQueryClient();
  reply = async () => answer(); conversations = [summary("c1"), summary("c2")];
  vi.mocked(request).mockReset().mockImplementation(async (path, options) => {
    if (path === "/ask") return reply(JSON.parse(String(options!.body)), options!.signal!);
    if (path === "/ask/conversations") return { conversations };
    if (path.startsWith("/ask/conversations/")) {
      if (options?.method === "DELETE") return { message: "Conversation deleted." };
      return { conversation: { ...summary("c2"), messages: [
        { role: "user", content: "Old question", citations: [] }, { role: "assistant", content: "Old answer [1].", confidence: "partial", citations: [{ n: 1, item: null }] },
      ] } };
    }
    if (path === "/content/loaf" || path === "/content/note") return { content: { _id: path.slice(9), title: path === "/content/loaf" ? "Sourdough loaf" : "Oven note", type: "note", link: "", notes: "Full notes", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01" } };
    if (path.startsWith("/content/search")) return { searchResults: [], nextCursor: null };
    if (path === "/user") return { user: { username: "Owner", aiFeaturesEnabled: false } };
    if (path.startsWith("/star")) return { starredPosts: [], nextCursor: null };
    return { contents: [], nextCursor: null, enabled: false, path: null, count: 0 };
  });
});
afterEach(() => { vi.useRealTimers(); cleanup(); client.clear(); localStorage.clear(); vi.restoreAllMocks(); });

const panel = () => screen.queryByRole("dialog", { name: "Ask Archive" });
const box = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Ask about your saved items" });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
async function open() {
  render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard)))));
  const user = userEvent.setup();
  await user.click(button("Ask Archive")); await screen.findByRole("textbox", { name: "Ask about your saved items" });
  return user;
}
async function openAndAsk(question = "How wet?") { const user = await open(); await fill(user, box(), question); await user.keyboard("{Enter}"); return user; }
const sources = () => within(screen.getByRole("list", { name: "Sources" })).getAllByRole("listitem");

it("works by keyboard: type, Enter sends, and the focus stays in the box", async () => {
  const user = await open();
  expect(document.activeElement).toBe(box());
  await user.type(box(), "  How wet? {Enter}");
  await screen.findByText("75%"); expect(asked()).toEqual([{ question: "How wet?" }]);
  expect(box().value).toBe(""); expect(document.activeElement).toBe(box());
});
it("keeps the conversation after closing, until a new chat is started", async () => {
  const user = await openAndAsk(); await screen.findByText("75%");
  await fill(user, box(), "And then?"); await user.keyboard("{Enter}"); await waitFor(() => expect(asked()[1]).toEqual({ question: "And then?", conversationId: "c1" }));
  await waitFor(() => expect(screen.getAllByText("75%")).toHaveLength(2));
  await user.keyboard("{Escape}"); expect(panel()).toBeNull(); expect(document.activeElement).toBe(button("Ask Archive"));
  await user.click(button("Ask Archive")); expect(screen.getAllByText("75%")).toHaveLength(2);
  await user.click(button("New chat")); expect(screen.queryByText("75%")).toBeNull();
  await fill(user, box(), "Fresh"); await user.keyboard("{Enter}"); await waitFor(() => expect(asked()[2]).toEqual({ question: "Fresh" }));
});
it("announces a new answer without its markers, but not an old conversation", async () => {
  const user = await openAndAsk();
  const live = panel()!.querySelector("[aria-live=polite]")!;
  await waitFor(() => expect(live.textContent).toBe("It is 75%. Bake it hot."));
  await user.click(button("Conversations")); await user.click(await screen.findByRole("button", { name: /^About c2/ }));
  await screen.findByText(/Old answer/); expect(live.textContent).toBe("");
});
it("links markers to their cards: a chip highlights its card and opens the item", async () => {
  const user = await openAndAsk();
  const [first, second] = await waitFor(() => { const chips = screen.getAllByRole("button", { name: /^Source / }); expect(chips).toHaveLength(3); return chips; });
  expect(first!.textContent).toBe("1"); expect(second!.getAttribute("aria-label")).toBe("Source 2: Oven note");
  const cards = sources();
  expect(cards[0]!.textContent).toContain("Sourdough loaf"); expect(cards[0]!.textContent).toContain("Crumb"); expect(cards[0]!.textContent).toContain("“75% hydration”");
  expect(cards[1]!.textContent).toContain("Note"); expect(within(cards[1]!).getByTestId("thumbnail-fallback")).toBeTruthy();
  const image = cards[0]!.querySelector("img")!; expect(image.getAttribute("loading")).toBe("lazy");
  fireEvent.error(image); expect(within(cards[0]!).getByTestId("thumbnail-fallback")).toBeTruthy();
  await user.click(second!);
  expect(cards.map(card => card.dataset.highlighted)).toEqual([undefined, "true"]);
  const detail = await screen.findByRole("dialog", { name: "Content details" });
  expect(within(detail).getByRole("heading", { name: "Oven note" })).toBeTruthy();
  await user.keyboard("{Escape}"); expect(panel()).toBeTruthy(); expect(document.activeElement).toBe(second);
});
it("opens the item from its card, and marks it as deleted if it is gone", async () => {
  const user = await openAndAsk();
  await user.click(await screen.findByRole("button", { name: /1\. Sourdough loaf/ }));
  expect(await screen.findByRole("dialog", { name: "Content details" })).toBeTruthy(); await user.keyboard("{Escape}");
  const before = vi.mocked(request).getMockImplementation()!;
  vi.mocked(request).mockImplementation(async (path, options) => { if (path === "/content/loaf") throw new ApiError(404, "request_failed", "Content not found."); return before(path, options); });
  await user.click(button(/1\. Sourdough loaf/));
  expect(await screen.findByText("This item has been deleted.")).toBeTruthy();
  expect(sources()[0]!.textContent).toContain("Deleted item"); expect(within(sources()[0]!).queryByRole("button")).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Content details" })).toBeNull();
});
it("renders no raw HTML or images, and links only to cited items", async () => {
  reply = async () => answer({ answer: 'See [the loaf](https://crumb.example/loaf), [bad](https://evil.example/), [script](javascript:alert(1)) <b id="raw">x</b> ![pixel](https://evil.example/p.png) `list[1]` [7] [1]' });
  await openAndAsk(); const link = await screen.findByRole("link", { name: "the loaf" });
  expect(link.getAttribute("href")).toBe("https://crumb.example/loaf"); expect(link.getAttribute("rel")).toContain("noopener");
  expect(within(panel()!).getAllByRole("link")).toHaveLength(1);
  expect(panel()!.querySelector("#raw")).toBeNull(); expect(panel()!.innerHTML).not.toContain("evil.example");
  expect(screen.getAllByRole("button", { name: /^Source / })).toHaveLength(1); expect(screen.getByText("list[1]")).toBeTruthy(); expect(panel()!.textContent).toContain("[7]");
});
it("notes a partial answer", async () => {
  reply = async () => answer({ confidence: "partial" });
  await openAndAsk(); expect(await screen.findByText("Partly answered from your saves")).toBeTruthy();
});
it("offers to search instead after a refusal, with the question filled in", async () => {
  reply = async () => refusal; const user = await openAndAsk("Any beekeeping tips?");
  expect((await screen.findAllByText("I couldn't find this in your saved items.")).length).toBeGreaterThan(0);
  expect(screen.queryByRole("list", { name: "Sources" })).toBeNull(); expect(screen.queryByText("Partly answered from your saves")).toBeNull();
  await user.click(button("Search instead"));
  expect(panel()).toBeNull(); expect((await screen.findByRole<HTMLInputElement>("combobox")).value).toBe("Any beekeeping tips?");
  await waitFor(() => expect(vi.mocked(request).mock.calls.some(([path]) => path.startsWith("/content/search?") && new URLSearchParams(path.split("?")[1]).get("q") === "Any beekeeping tips?")).toBe(true));
  await user.keyboard("{Escape}"); expect(document.activeElement).toBe(button("Ask Archive"));
});
it("shows its progress, allows one request at a time, and cancels", async () => {
  let signal!: AbortSignal;
  reply = (_body, given) => { signal = given; return new Promise(() => {}); };
  await open(); vi.useFakeTimers();
  fireEvent.change(box(), { target: { value: "Slow?" } });
  const submit = button("Ask"); fireEvent.click(submit); fireEvent.click(submit); fireEvent.submit(box().form!);
  expect(asked()).toHaveLength(1); expect((submit as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("Searching your archive...")).toBeTruthy();
  act(() => { vi.advanceTimersByTime(1500); }); expect(screen.getByText("Writing an answer...")).toBeTruthy();
  fireEvent.click(button("Cancel"));
  expect(signal.aborted).toBe(true); expect(screen.queryByText("Writing an answer...")).toBeNull(); expect(screen.queryByRole("alert")).toBeNull();
  expect(box().value).toBe("Slow?"); expect(document.activeElement).toBe(box());
});
it("ignores an answer that arrives after cancelling", async () => {
  let finish!: (value: unknown) => void;
  reply = () => new Promise(done => { finish = done; });
  const user = await openAndAsk(); await user.click(button("Cancel"));
  await act(async () => finish(answer())); expect(screen.queryByText("75%")).toBeNull();
});
it.each([
  [new ApiError(429, "rate_limited", "Too many requests."), /reached the limit for questions/],
  [new ApiError(504, "timeout", "x"), "The AI took too long, try again."],
  [new ApiError(503, "provider_busy", "x"), /AI service is busy/],
  [new ApiError(0, "network_error", "x"), /Unable to connect/],
  [new ApiError(500, "request_failed", "x"), /Unable to get an answer/],
  [new Error("x"), /Unable to get an answer/],
])("explains %s and retries the same question", async (error, text) => {
  reply = async () => { throw error; };
  const user = await openAndAsk(); expect((await screen.findByRole("alert")).textContent).toMatch(text);
  expect(asked()).toHaveLength(1); reply = async () => answer();
  await user.click(button("Retry")); await screen.findByText("75%");
  expect(asked()).toEqual([{ question: "How wet?" }, { question: "How wet?" }]);
  expect(screen.queryByRole("alert")).toBeNull(); expect(screen.getAllByText("How wet?")).toHaveLength(1); expect(document.activeElement).toBe(box());
});
it("points to the AI setting when it is off, and has no retry when the server has no AI", async () => {
  reply = async () => { throw new ApiError(403, "ai_unavailable", "Off"); };
  const user = await openAndAsk(); expect((await screen.findByRole("alert")).textContent).toContain("turned off for your account"); expect(button("Retry")).toBeTruthy();
  await user.click(button("Open AI features in Settings"));
  expect(panel()).toBeNull(); expect(await screen.findByRole("dialog", { name: "Settings" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("checkbox", { name: "Use AI features" })));
  await user.keyboard("{Escape}"); await user.click(button("Ask Archive"));
  reply = async () => { throw new ApiError(503, "ai_unavailable", "None"); };
  await user.click(button("Retry")); await screen.findByText(/not available right now/); expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
});
it("switches conversations, showing deleted items and continuing the opened one", async () => {
  const user = await openAndAsk(); await screen.findByText("75%");
  await user.click(button("Conversations")); await user.click(await screen.findByRole("button", { name: /^About c2/ }));
  await screen.findByText(/Old answer/); expect(screen.queryByText("75%")).toBeNull();
  expect(screen.getByText("Old question")).toBeTruthy(); expect(screen.getByText("Partly answered from your saves")).toBeTruthy();
  expect(sources()[0]!.textContent).toContain("Deleted item");
  await user.click(button("Source 1: Deleted item")); expect(sources()[0]!.dataset.highlighted).toBe("true"); expect(screen.queryByRole("dialog", { name: "Content details" })).toBeNull();
  await fill(user, box(), "More?"); await user.keyboard("{Enter}"); await waitFor(() => expect(asked()[1]).toEqual({ question: "More?", conversationId: "c2" }));
});
it("offers a new chat when the conversation has expired", async () => {
  const user = await openAndAsk(); await screen.findByText("75%");
  reply = async ({ conversationId }) => { if (conversationId) throw new ApiError(404, "not_found", "Conversation not found."); return answer({ answer: "Fresh start [1].", conversationId: "c9" }); };
  await fill(user, box(), "Still there?"); await user.keyboard("{Enter}"); await user.click(await screen.findByRole("button", { name: "Ask in a new chat" }));
  expect((await screen.findAllByText(/Fresh start/)).length).toBeGreaterThan(0); expect(screen.queryByText("75%")).toBeNull(); expect(asked().at(-1)).toEqual({ question: "Still there?" });
});
it("deletes a conversation only after the time to undo has passed", async () => {
  const user = await openAndAsk(); await screen.findByText("75%");
  await user.click(button("Conversations")); await screen.findByRole("button", { name: "Delete conversation: About c1" });
  vi.useFakeTimers();
  fireEvent.click(button("Delete conversation: About c1"));
  expect(screen.queryByRole("button", { name: "Delete conversation: About c1" })).toBeNull(); expect(screen.getByText("Conversation deleted.")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); }); expect(calls("/ask/conversations/c1", "DELETE")).toHaveLength(0);
  fireEvent.click(button("Undo")); expect(button("Delete conversation: About c1")).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(20000); }); expect(calls("/ask/conversations/c1", "DELETE")).toHaveLength(0);
  fireEvent.click(button("Delete conversation: About c1"));
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  expect(calls("/ask/conversations/c1", "DELETE")).toHaveLength(1); expect(screen.queryByText("Conversation deleted.")).toBeNull();
  fireEvent.click(button("Conversations")); expect(screen.queryByText("75%")).toBeNull(); // It was the open one.
});
it("sends a waiting deletion when the page closes, and shows the conversation again if deleting fails", async () => {
  const user = await open(); await user.click(button("Conversations"));
  await user.click(await screen.findByRole("button", { name: "Delete conversation: About c1" }));
  fireEvent(window, new Event("pagehide"));
  expect(calls("/ask/conversations/c1", "DELETE")[0]![1]).toMatchObject({ keepalive: true });
  const before = vi.mocked(request).getMockImplementation()!;
  vi.mocked(request).mockImplementation(async (path, options) => { if (options?.method === "DELETE") throw new ApiError(500, "request_failed", "x"); return before(path, options); });
  vi.useFakeTimers(); fireEvent.click(button("Delete conversation: About c2"));
  await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
  expect(screen.getByRole("alert").textContent).toContain("Unable to delete"); expect(button("Delete conversation: About c2")).toBeTruthy();
});
it("asks from the command palette in a new chat, without interrupting a question already being answered", async () => {
  const user = await openAndAsk(); await screen.findByText("75%"); await user.keyboard("{Escape}");
  const fromPalette = async (text: string) => {
    fireEvent.keyDown(document.activeElement!, { key: "k", ctrlKey: true });
    await fill(user, await screen.findByRole("combobox"), text); await user.click(await screen.findByRole("option", { name: `Ask Archive: ${text}` }));
  };
  reply = () => new Promise(() => {});
  await fromPalette("oven heat"); await screen.findByText("Searching your archive...");
  expect(panel()).toBeTruthy(); expect(asked()[1]).toEqual({ question: "oven heat" }); expect(screen.queryByText("75%")).toBeNull();
  await fromPalette("second one"); await waitFor(() => expect(box().value).toBe("second one")); expect(asked()).toHaveLength(2);
});
it.each(["empty", "answer", "error", "list"])("has no axe violations (%s)", async view => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  if (view === "error") reply = async () => { throw new ApiError(504, "timeout", "x"); };
  const user = view === "empty" ? await open() : await openAndAsk();
  if (view === "answer") await screen.findByText("75%");
  if (view === "error") await screen.findByRole("alert");
  if (view === "list") { await screen.findByText("75%"); await user.click(button("Conversations")); await user.click(await screen.findByRole("button", { name: "Delete conversation: About c1" })); }
  const result = await axe.run(panel()!, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map(v => ({ id: v.id, nodes: v.nodes.map(n => n.html) }))).toEqual([]);
});
