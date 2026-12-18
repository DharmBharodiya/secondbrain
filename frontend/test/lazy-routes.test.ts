import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../src/Context/AuthProvider";
import App from "../src/App";
vi.mock("../src/pages/HomePage", () => ({ default: () => h("h1", null, "Landing page loaded") }));
afterEach(cleanup);
it("shows an accessible loading fallback while the landing route loads", async () => {
  render(h(QueryClientProvider, { client: new QueryClient() }, h(AuthProvider, null, h(MemoryRouter, null, h(App)))));
  expect(screen.getByRole("status").textContent).toBe("Loading page...");
  expect(await screen.findByRole("heading", { name: "Landing page loaded" })).toBeTruthy();
});
