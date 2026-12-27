import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "../src/api/client";
import Dashboard from "../src/pages/Dashboard";
import ShareBoard from "../src/pages/Shareboard";
const state = vi.hoisted(() => ({
  library: { data: [] as unknown[], isPending: false, isError: false, error: null as unknown, refetch: vi.fn() },
  board: { data: { content: [], shareQuote: { username: "Owner" } }, isPending: false, isError: false, error: null as unknown, refetch: vi.fn() },
}));
vi.mock("../src/hooks/useContentQueries", () => ({
  useFetchUser: () => ({ data: { user: { username: "Owner" } } }),
  useInboxContent: () => ({ data: [] }), useMarkOpened: () => ({ mutate: vi.fn() }),
  useOpenedContent: () => ({ data: undefined }), useSearchContent: () => ({ ...state.library, data: [] }), useFetchUserContent: () => state.library, useFetchStarredContent: () => state.library,
  useSetSharedBoard: () => ({}), useShareBoard: () => state.board,
  useBoardSharing: () => ({ data: { enabled: true, path: "/brain/test" }, isPending: false, isError: false }),
}));
vi.mock("../src/components/Navbar", () => ({ default: () => null }));
vi.mock("../src/components/Navbar2", () => ({ default: () => null }));
vi.mock("../src/components/Dashboard/Sidebar", () => ({ default: () => null }));
vi.mock("../src/components/Dashboard/StarComponent", () => ({ default: () => null }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(state.library, { data: [], isPending: false, isError: false, error: null });
  Object.assign(state.board, { isPending: false, isError: false, error: null });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });
async function render(component: typeof Dashboard) {
  await act(async () => root.render(h(QueryClientProvider, { client: new QueryClient() }, h(MemoryRouter, null, h(component)))));
}
it("uses the current origin and the real sharing state on mount", async () => {
  await render(Dashboard);
  const link = [...container.querySelectorAll("a")].find(link => link.textContent === "Access Sharable Link");
  expect(link?.href).toBe(window.location.origin + "/brain/test");
});
it.each([Dashboard, ShareBoard])("shows loading instead of empty content", async (component) => {
  state.library.isPending = state.board.isPending = true;
  await render(component);
  expect(container.textContent).toContain("Loading");
  expect(container.textContent).not.toContain("No links yet");
});
it.each([Dashboard, ShareBoard])("shows retryable failures instead of empty content", async (component) => {
  state.library.isError = state.board.isError = true;
  state.library.error = state.board.error = new ApiError(500, "internal", "Server error");
  await render(component);
  const retry = [...container.querySelectorAll("button")].find(button => button.textContent === "Retry")!;
  expect(retry).toBeDefined();
  await act(async () => retry.click());
  expect(component === Dashboard ? state.library.refetch : state.board.refetch).toHaveBeenCalled();
  expect(container.textContent).not.toContain("No links yet");
});
it.each([[403, "This board is private"], [404, "Board not found"]] as const)("distinguishes board status %s", async (status, message) => {
  state.board.isError = true; state.board.error = new ApiError(status, "request_failed", "Request failed");
  await render(ShareBoard); expect(container.textContent).toContain(message);
});
it("distinguishes no search results from an empty collection", async () => {
  state.library.data = [{ _id: "id", title: "Saved item", type: "default", tags: [], createdAt: "2026-01-01", link: "", notes: "" }];
  await render(Dashboard);
  const input = container.querySelector('input[placeholder="Search..."]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "unmatched");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });
  expect(container.textContent).toContain("No search results");
  expect(container.textContent).not.toContain("No links yet");
});
