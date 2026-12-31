import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../src/Context/AuthProvider";
import Hero from "../src/components/Hero";
import ShareBoard from "../src/pages/Shareboard";
import NotFound from "../src/pages/NotFound";
import InfoPage from "../src/pages/InfoPage";
import Dashboard from "../src/pages/Dashboard";
// Loaded up front: a first import inside a test would count against its timeout.
import "../src/components/ask/AskPanel";
import { request } from "../src/api/client";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
afterEach(() => { cleanup(); localStorage.clear(); });
function Location() { return h("output", { "data-testid": "location" }, useLocation().pathname); }
function mount(element: React.ReactNode, path = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(request).mockImplementation(async path => path.startsWith("/brain/") ? { content: [], shareQuote: { username: "Owner" } } : { contents: [], starredPosts: [], user: { username: "Owner" } });
  return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, { initialEntries: [path] }, element, h(Location)))));
}
it("Learn more navigates to the implemented info topic", async () => {
  mount(h(Hero)); await userEvent.click(screen.getByText(/learn more/i));
  expect(screen.getByTestId("location").textContent).toBe("/info/How%20it%20works");
});
it("the shared board create CTA navigates to signup", async () => {
  mount(h(ShareBoard)); await userEvent.click(await screen.findByText("Create your own archive like this"));
  expect(screen.getByTestId("location").textContent).toBe("/signup");
});
it.each(["light", "dark"])("NotFound respects %s theme and links home", theme => {
  localStorage.setItem("theme", theme);
  mount(h(NotFound));
  expect(screen.getByText("404").parentElement!.className).toContain(theme === "dark" ? "bg-black" : "bg-white");
  expect(screen.getByRole("link", { name: "Go home" }).getAttribute("href")).toBe("/");
});
it("an unknown info topic shows a not-found message", () => {
  mount(h(Routes, null, h(Route, { path: "/info/:topic", element: h(InfoPage) })), "/info/unknown");
  expect(screen.getByText("Topic not found")).toBeTruthy();
});
it("the Ask panel fills narrow screens and sits at the side of wide ones", async () => {
  localStorage.setItem("token", "synthetic"); mount(h(Dashboard));
  await userEvent.click(screen.getByRole("button", { name: "Ask Archive" }));
  const panel = screen.getByRole("dialog", { name: "Ask Archive" });
  for (const name of ["inset-0", "h-dvh", "md:left-auto", "md:w-[28rem]"]) expect(panel.className.split(" ")).toContain(name);
});
