import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import ContentForm from "../src/components/ContentForm";
import { fill } from "./fill";
import Dashboard from "../src/pages/Dashboard";
import { request } from "../src/api/client";
import { contentData } from "../src/api/contentCache";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
let client: QueryClient;
beforeEach(() => { localStorage.setItem("token", "synthetic"); client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } }); vi.mocked(request).mockResolvedValue({ message: "Content added." }); });
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.clearAllMocks(); });
function mount(element: React.ReactNode) { render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element)))); }
it.each([
  ["https://youtu.be/dQw4w9WgXcQ", "YouTube"], ["https://x.com/user/status/123", "X"], ["https://instagram.com/p/abc/", "Instagram"],
  ["https://pin.it/abc", "Pinterest"], ["https://open.spotify.com/track/abc", "Spotify"], ["https://example.com/story", "Website"], ["A note", "Note"], ["https://example.com/story great read", "Note"], ["https://example.com/story\nMy thoughts", "Note"], ["https://constructor/story", "Website"], ["https://__proto__/story", "Website"],
])("detects %s as %s", async (value, kind) => {
  mount(h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() }));
  await fill(userEvent.setup(), screen.getByLabelText("Paste a link or write a note"), value);
  expect(screen.getByLabelText("Detected kind").textContent).toBe(kind);
});
it.each(["https://example.com/story", "First line\nMore thoughts", "https://example.com/story\nMy thoughts"])("saves %s without a title and closes immediately after the save", async value => {
  const close = vi.fn(); mount(h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: close }));
  const user = userEvent.setup(); await fill(user, screen.getByLabelText("Paste a link or write a note"), value);
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  // Not simply the first request: the form also looks a link up if saving takes longer than 400 ms.
  const body = vi.mocked(request).mock.calls.find(([path]) => path === "/content")![1]!.body as FormData;
  expect(body.get("title")).toBe(""); const isLink = value === "https://example.com/story";
  expect(body.get("link")).toBe(isLink ? value : ""); expect(body.get("text")).toBe(isLink ? null : value);
  expect((screen.getByText("More options").parentElement as HTMLDetailsElement).open).toBe(false);
});
it("opens a prefilled form for dashboard paste and ignores paste into an input", async () => {
  client.setQueryData(["user", "synthetic"], { user: { username: "Owner" } });
  client.setQueryData(["userContent", "synthetic"], contentData([])); client.setQueryData(["starredContent", "synthetic"], contentData([]));
  client.setQueryData(["boardSharing", "synthetic"], { enabled: false, path: null });
  mount(h(Dashboard)); const search = screen.getByLabelText("Search your archive"); search.focus();
  fireEvent.paste(search, { clipboardData: { getData: () => "https://example.com/ignored" } });
  expect(screen.queryByRole("dialog", { name: "Add content" })).toBeNull();
  (document.activeElement as HTMLElement).blur();
  fireEvent.paste(document.body, { clipboardData: { getData: () => "https://example.com/pasted" } });
  expect(await screen.findByRole("dialog", { name: "Add content" })).toBeTruthy();
  expect((screen.getByLabelText("Paste a link or write a note") as HTMLTextAreaElement).value).toBe("https://example.com/pasted");
});
