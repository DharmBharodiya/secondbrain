import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import { request } from "../src/api/client";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
const item = (title: string) => ({ _id: title, title, type: "note", link: "", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01", inInbox: true });
let client: QueryClient;
beforeEach(() => {
  localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(request).mockImplementation(async path => {
    if (path === "/content/inbox/count") return { count: 1 };
    if (path.startsWith("/content")) return { contents: [item(path.includes("view=inbox") ? "Inbox item" : "Library item")], nextCursor: "next" };
    if (path.startsWith("/star")) return { starredPosts: [{ contentId: item("Starred item") }], nextCursor: "next" };
    if (path === "/user") return { user: { username: "Owner" } };
    return { enabled: false, path: null };
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); });
it.each([
  ["Library", "Library item", () => {}],
  ["Starred", "Starred item", () => { fireEvent.click(screen.getByRole("button", { name: "starred" })); }],
  ["Inbox", "Inbox item", () => { fireEvent.click(screen.getByRole("button", { name: /^Inbox/ })); }],
])("%s places Load more after the list in the same ordered block", async (_view, title, show) => {
  render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard)))));
  show();
  const entry = await screen.findByRole("button", { name: `Open ${title}` }), more = await screen.findByRole("button", { name: "Load more" });
  expect(entry.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The dashboard reorders its direct children on small screens, so both must move as one block.
  const block = more.closest(".dashboard-list");
  expect(block).not.toBeNull(); expect(block!.contains(entry)).toBe(true);
  for (const element of block!.querySelectorAll("*")) expect(element.getAttribute("class") ?? "").not.toMatch(/(^|[\s:])-?order-/);
});
it("no stylesheet rule reorders anything inside the list block", () => {
  const css = readFileSync("src/index.css", "utf8");
  const ordered = [...css.matchAll(/([^{}]+)\{[^{}]*\border:/g)].map(match => match[1]).join(" ");
  expect(ordered).toContain(".dashboard-list"); expect(ordered).not.toMatch(/dashboard-(collection|intents|load)/);
});
