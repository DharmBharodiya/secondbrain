import { contentData } from "../src/api/contentCache";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Navbar from "../src/components/Navbar";
import Navbar2 from "../src/components/Navbar2";
import { request } from "../src/api/client";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
  client.setQueryData(["userContent", "synthetic"], contentData([]));
  client.setQueryData(["inboxCount", "synthetic"], 4);
  client.setQueryData(["revisit", "synthetic"], { enabled: true, date: "2026-02-01", entries: [], remaining: 2, nextListAt: "2099-01-01T00:00:00.000Z" });
  vi.mocked(request).mockRejectedValue(new Error("Unexpected request"));
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); });
const mount = (element: React.ReactNode) => render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element))));

// jsdom cannot measure contrast (npm run e2e:contrast does). Dialogs are drawn outside the themed page, so they must set their own colors.
it.each([["the dashboard menu", Navbar2, "synthetic"], ["the public menu", Navbar, ""]] as const)("%s takes every color from the theme", async (_name, Bar, token) => {
  localStorage.setItem("theme", "dark"); localStorage.setItem("token", token);
  mount(h(Bar)); const user = userEvent.setup();
  expect(document.documentElement.dataset.theme).toBe("dark");
  await user.click(screen.getByRole("button", { name: "Open menu" }));
  const menu = screen.getByRole("dialog", { name: "Navigation" });
  if (token) {
    await user.click(within(menu).getByRole("button", { name: "folders" }));
    expect(within(menu).getByTestId("inbox-badge").textContent).toBe("4");
    expect(within(menu).getByTestId("revisit-badge").textContent).toBe("2");
  }
  expect(menu.className.split(" ")).toEqual(expect.arrayContaining(["bg-page", "text-ink"]));
  const classes = [menu, ...menu.querySelectorAll("*")].flatMap(element => (element.getAttribute("class") ?? "").split(/\s+/));
  expect(classes.filter(name => /(^|:)(bg|text|border)-(black|white|orange-\d+)/.test(name))).toEqual([]);
  await user.click(within(menu).getByRole("button", { name: "Toggle theme" }));
  expect(document.documentElement.dataset.theme).toBe("light");
});
