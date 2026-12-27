import { afterEach, expect, it, vi } from "vitest";
import { act, createElement as h, useContext } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthContext } from "../src/Context/AuthContext";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import ShareBoard from "../src/pages/Shareboard";
const state = vi.hoisted(() => ({
  user: { data: { user: { username: "First" } } },
  board: { data: { content: [], shareQuote: { username: "First", sharedQuote: "Quote" } }, refetch: vi.fn() },
}));
vi.mock("../src/hooks/useContentQueries", () => ({
  useFetchUser: () => state.user,
  useFetchUserContent: () => ({ data: [] }),
  useInboxContent: () => ({ data: [] }), useMarkOpened: () => ({ mutate: vi.fn() }),
  useOpenedContent: () => ({ data: undefined }), useSearchContent: () => ({ data: [] }),
  useFetchStarredContent: () => ({ data: [] }),
  useSetSharedBoard: () => ({}),
  useBoardSharing: () => ({ data: { enabled: false, path: null } }),
  useShareBoard: () => state.board,
}));
vi.mock("../src/components/Navbar", () => ({ default: () => null }));
vi.mock("../src/components/Navbar2", () => ({ default: () => null }));
vi.mock("../src/components/Dashboard/Sidebar", () => ({ default: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
let container: HTMLDivElement;
vi.stubGlobal("IntersectionObserver", class {
  observe() {} unobserve() {} disconnect() {}
});
function mount(element: React.ReactNode) {
  if (!root) { container = document.createElement("div"); document.body.append(container); root = createRoot(container); }
  return act(async () => { root!.render(element); });
}
function app(element: React.ReactNode) {
  return h(QueryClientProvider, { client: new QueryClient() }, h(AuthProvider, null, h(MemoryRouter, null, element)));
}
afterEach(async () => {
  if (root) { await act(async () => root!.unmount()); container.remove(); root = undefined; }
  localStorage.clear();
});
it("restores stored auth and clears it on logout", async () => {
  localStorage.setItem("token", "synthetic-token");
  function Probe() { const auth = useContext(AuthContext); return h("button", { onClick: auth.logOut }, `${auth.token}:${auth.loggedIn}`); }
  await mount(h(AuthProvider, null, h(Probe)));
  expect(container.textContent).toBe("synthetic-token:true");
  await act(async () => container.querySelector("button")!.click());
  expect(container.textContent).toBe(":false");
  expect(localStorage.getItem("token")).toBeNull();
});
it("updates the dashboard name when fetched user data changes", async () => {
  await mount(app(h(Dashboard)));
  expect(container.textContent).toContain("First's Dashboard");
  state.user = { data: { user: { username: "Second" } } };
  await mount(app(h(Dashboard)));
  expect(container.textContent).toContain("Second's Dashboard");
});
it("updates the shared board owner directly from fetched data", async () => {
  await mount(app(h(ShareBoard)));
  expect(container.textContent).toContain("First's Shared Archive");
  state.board = { ...state.board, data: { content: [], shareQuote: { username: "Second", sharedQuote: "New quote" } } };
  await mount(app(h(ShareBoard)));
  expect(container.textContent).toContain("Second's Shared Archive");
  expect(container.textContent).toContain("New quote");
});
