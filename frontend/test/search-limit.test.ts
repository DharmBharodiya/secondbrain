import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import { ApiError, request } from "../src/api/client";
import { createQueryClient } from "../src/api/queryClient";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
const message = /You're searching very fast\. Wait a moment and try again\./;
const item = (title: string, pending = false) => ({ _id: title, title, type: "note", link: "", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01",
  ...(pending ? { enrichment: { status: "pending" } } : {}) });
const searches = () => vi.mocked(request).mock.calls.filter(([path]) => path.startsWith("/content/search")).map(([path]) => new URLSearchParams(path.split("?")[1]).get("q") ?? path);
let client: QueryClient;
let search: (query: string) => Promise<unknown>;
beforeEach(async () => {
  vi.useFakeTimers();
  localStorage.setItem("token", "synthetic");
  // The application's own client, so its retry rule is what is tested.
  client = createQueryClient();
  search = async () => { throw new ApiError(429, "rate_limited", "Too many requests."); };
  vi.mocked(request).mockReset().mockImplementation(async path => {
    if (path === "/content/inbox/count") return { count: 0 };
    if (path.startsWith("/content/search")) return search(path);
    if (path.startsWith("/content")) return { contents: [item("Library item")], nextCursor: null };
    if (path.startsWith("/star")) return { starredPosts: [], nextCursor: null };
    if (path === "/user") return { user: { username: "Owner" } };
    return { enabled: false, path: null };
  });
  render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard)))));
  await wait(50);
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.useRealTimers(); });
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function type(value: string) {
  fireEvent.change(screen.getByRole("searchbox", { name: "Search your archive" }), { target: { value } });
  // The debounced search starts once the first wait has rendered it.
  await wait(400); await wait(50);
}
const shown = (title: string) => screen.queryByRole("button", { name: `Open ${title}` });

it("explains a rate-limited search below the box, keeps the previous results and sends no retry", async () => {
  const limited = search;
  search = async () => ({ searchResults: [item("Bread result")], nextCursor: null });
  await type("bread");
  expect(shown("Bread result")).toBeTruthy(); expect(screen.queryByText(message)).toBeNull();
  search = limited;
  await type("bread oven");
  const alert = screen.getByText(message);
  expect(alert.getAttribute("role")).toBe("alert");
  expect(screen.getByRole("banner", { name: "Dashboard controls" }).nextElementSibling).toBe(alert);
  expect(shown("Bread result")).toBeTruthy();
  expect(screen.queryByText(/Unable to load your collection/)).toBeNull();
  await wait(60000);
  expect(searches()).toHaveLength(2);
  search = async () => ({ searchResults: [item("Oven result")], nextCursor: null });
  fireEvent.click(screen.getByRole("button", { name: "Try again" })); await wait(50);
  expect(shown("Oven result")).toBeTruthy(); expect(shown("Bread result")).toBeNull(); expect(screen.queryByText(message)).toBeNull();
});
it("keeps the library on screen when the first search is limited, and clears the message with the search", async () => {
  await type("bread");
  expect(screen.getByText(message)).toBeTruthy(); expect(shown("Library item")).toBeTruthy();
  await type("");
  expect(screen.queryByText(message)).toBeNull(); expect(shown("Library item")).toBeTruthy();
});
it("stops polling for link previews once a search is limited", async () => {
  const limited = search;
  search = async () => ({ searchResults: [item("Pending result", true)], nextCursor: null });
  await type("bread"); search = limited;
  await wait(30000);
  expect(searches()).toHaveLength(2);
  expect(screen.getByText(message)).toBeTruthy(); expect(shown("Pending result")).toBeTruthy();
});
it("still retries other search failures three times", async () => {
  search = async () => { throw new ApiError(500, "internal", "Server error."); };
  await type("bread"); await wait(30000);
  expect(searches()).toHaveLength(4);
  expect(screen.getByText(/Unable to load your collection/)).toBeTruthy(); expect(screen.queryByText(message)).toBeNull();
});
