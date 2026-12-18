import { contentData } from "../src/api/contentCache";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import { request } from "../src/api/client";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
let client: QueryClient;
beforeEach(() => {
  localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["userContent", "synthetic"], contentData([]));
  client.setQueryData(["starredContent", "synthetic"], contentData([]));
  client.setQueryData(["user", "synthetic"], { user: { username: "Owner" } });
  client.setQueryData(["boardSharing", "synthetic"], { enabled: true, path: "/brain/" + "long".repeat(100) });
  vi.mocked(request).mockRejectedValue(new Error("Unexpected request"));
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); });
it("gives search its own row below labelled header actions and retains the mobile menu", () => {
  const { container } = render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard)))));
  const header = screen.getByRole("banner", { name: "Dashboard controls" });
  const top = header.querySelector('[data-header-row="top"]')!;
  const search = header.querySelector('[data-header-row="search"]')!;
  expect(top).toBeTruthy(); expect(search).toBeTruthy();
  expect(search.contains(screen.getByRole("searchbox", { name: "Search your archive" }))).toBe(true);
  expect(top.contains(search)).toBe(false);
  expect(top.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  for (const name of ["Add content", "Toggle board sharing", "Chat with Archive", "Toggle theme", "Open menu"]) {
    expect(within(top).getByRole("button", { name })).toBeTruthy();
  }
  expect(screen.getByRole("link", { name: "Access Sharable Link" }).closest(".dashboard-share-feedback")).toBeTruthy();
  expect(container.querySelectorAll('button[aria-label="Add content"]').length).toBe(1);
});
