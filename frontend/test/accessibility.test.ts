import { contentData } from "../src/api/contentCache";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
// Loaded up front: a first import inside a test would count against its timeout.
import "../src/components/ask/AskPanel";
import "../src/components/Settings";
import "../src/pages/CommentsPage";
import ContentForm from "../src/components/ContentForm";
import ContentCard from "../src/components/Dashboard/ContentCard";
import ShareBoard from "../src/pages/Shareboard";
import { request } from "../src/api/client";
import type { ContentItem } from "../src/api/types";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
const item: ContentItem = { _id: "item", title: "Accessible item", type: "note", link: "https://example.com/item", notes: "Notes", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01" };
let client: QueryClient;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(["userContent", "synthetic"], contentData([item]));
  client.setQueryData(["starredContent", "synthetic"], contentData([]));
  client.setQueryData(["user", "synthetic"], { user: { username: "Owner" } });
  client.setQueryData(["boardSharing", "synthetic"], { enabled: true, path: "/brain/board" });
  vi.mocked(request).mockResolvedValue({ content: [item], shareQuote: { username: "Owner" }, comments: [] });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.restoreAllMocks(); });
function mount(element: React.ReactNode) {
  return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, { initialEntries: ["/brain/board"] }, element))));
}
it.each([
  ["Dashboard", () => h(Dashboard)],
  ["ContentForm", () => h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() })],
  ["ContentCard", () => h(ContentCard, { content: item, setcardopen: vi.fn(), onOpenItem: vi.fn(), onPickColor: vi.fn() })],
  ["ShareBoard", () => h(Routes, null, h(Route, { path: "/brain/:shareId", element: h(ShareBoard) }))],
] as const)("%s has no serious or critical axe violations", async (_name, element) => {
  mount(element());
  if (_name === "ShareBoard") await screen.findByText("Owner's Shared Archive");
  // jsdom has no layout/color computation; all other axe rules remain enabled.
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => ({ id: v.id, nodes: v.nodes.map(n => n.html) }))).toEqual([]);
});
it("opens add content by keyboard, traps focus, closes on Escape and returns focus", async () => {
  mount(h(Dashboard)); const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name: "Add content" }); trigger.focus();
  await user.keyboard("{Enter}");
  const dialog = screen.getByRole("dialog", { name: "Add content" });
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  for (let i = 0; i < 15; i++) { await user.tab(); expect(dialog.contains(document.activeElement)).toBe(true); }
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull(); expect(document.activeElement).toBe(trigger);
});
it("restores focus through nested detail/edit dialogs", async () => {
  mount(h(Dashboard)); const user = userEvent.setup();
  const open = screen.getByRole("button", { name: "Open Accessible item" });
  await user.click(open);
  const edit = screen.getByRole("button", { name: "Edit content" });
  await user.click(edit);
  expect(screen.getByRole("dialog", { name: "Edit content" })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog", { name: "Content details" })).toBeTruthy();
  expect(document.activeElement).toBe(edit);
  await user.keyboard("{Escape}"); expect(document.activeElement).toBe(open);
});
it.each([["settings", "Settings"], ["Ask Archive", "Ask Archive"]])("%s opens an accessible dialog and returns focus", async (name, title) => {
  mount(h(Dashboard)); const user = userEvent.setup();
  const trigger = screen.getByRole("button", { name }); await user.click(trigger);
  expect(screen.getByRole("dialog", { name: title })).toBeTruthy();
  await user.keyboard("{Escape}"); expect(document.activeElement).toBe(trigger);
});
it("the labelled Comments button opens a dialog and restores focus", async () => {
  mount(h(Routes, null, h(Route, { path: "/brain/:shareId", element: h(ShareBoard) })));
  const trigger = await screen.findByRole("button", { name: "Comments" }); const user = userEvent.setup();
  await user.click(trigger); expect(screen.getByRole("dialog", { name: "Board comments" })).toBeTruthy();
  await user.keyboard("{Escape}"); expect(document.activeElement).toBe(trigger);
});
