import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import { request } from "../src/api/client";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
afterEach(() => { cleanup(); vi.useRealTimers(); localStorage.clear(); vi.unstubAllGlobals(); });
it("loads the next server page when the scroll sentinel intersects and keeps a button fallback", async () => {
  let intersect: IntersectionObserverCallback = () => {};
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: IntersectionObserverCallback) { intersect = callback; }
    observe() {} unobserve() {} disconnect() {}
  });
  localStorage.setItem("token", "synthetic");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const item = (id: string) => ({ _id: id, title: id, type: "note", link: "", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2020-01-01", updatedAt: "2020-01-01" });
  vi.mocked(request).mockImplementation(async path => {
    if (path.startsWith("/content")) return { contents: [item(path.includes("cursor=") ? "Second" : "First")], nextCursor: path.includes("cursor=") ? null : "next" };
    if (path.startsWith("/star")) return { starredPosts: [], nextCursor: null };
    if (path === "/user") return { user: { username: "Owner" } };
    return { enabled: false, path: null };
  });
  render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard)))));
  await screen.findByRole("button", { name: "Open First" });
  expect(screen.getByRole("button", { name: "Load more" })).toBeTruthy();
  await act(async () => intersect([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
  await screen.findByRole("button", { name: "Open Second" });
  expect(screen.getByRole("button", { name: "Open First" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  expect(vi.mocked(request).mock.calls.filter(([path]) => path.includes("cursor=next"))).toHaveLength(1);
  client.clear();
});
it("debounces search for 300ms and sends the query to the server", async () => {
  localStorage.setItem("token", "synthetic");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(request).mockReset().mockImplementation(async path => {
    if (path.startsWith("/content/search")) return { searchResults: [], nextCursor: null };
    if (path.startsWith("/content")) return { contents: [], nextCursor: null };
    if (path.startsWith("/star")) return { starredPosts: [], nextCursor: null };
    if (path === "/user") return { user: { username: "Owner" } };
    return { enabled: false, path: null };
  });
  render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard)))));
  // A fake clock, because a slow computer can take longer than 300 ms between two keys.
  vi.useFakeTimers(); const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  for (const value of ["n", "need", "needle"]) { fireEvent.change(screen.getByRole("searchbox"), { target: { value } }); await wait(299); }
  expect(vi.mocked(request).mock.calls.some(([path]) => path.startsWith("/content/search"))).toBe(false);
  await wait(1); await wait(50);
  expect(vi.mocked(request).mock.calls.map(([path]) => path).filter(path => path.startsWith("/content/search")).map(path => new URLSearchParams(path.split("?")[1]).get("q"))).toEqual(["needle"]);
  client.clear();
});
