import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { MemoryRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../src/Context/AuthProvider";
import App from "../src/App";
import Footer from "../src/components/Footer";
// Loaded up front: a first import inside a test would count against its timeout.
import "../src/pages/PrivacyPage";
import "../src/pages/SignupPage";
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); });
function mount(path: string, element = h(App)) {
  return render(h(QueryClientProvider, { client: new QueryClient() }, h(AuthProvider, null, h(MemoryRouter, { initialEntries: [path] }, element))));
}
it.each([["signed out", null], ["signed in", "synthetic"]])("renders at /privacy when %s, naming every provider and the opt-out", async (_name, token) => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  if (token) localStorage.setItem("token", token);
  mount("/privacy");
  expect(await screen.findByRole("heading", { name: "Privacy" })).toBeTruthy();
  expect(screen.getAllByRole("term").map(term => term.textContent)).toEqual(["Google Gemini", "Cloudinary", "MongoDB Atlas", "Render", "Vercel"]);
  const text = screen.getByRole("main").textContent;
  for (const fact of ["free tier", "may use this content to improve its products", "at any time in Settings", "delete your whole account in Settings", "within a few minutes", "no automatic database backups", "up to 30 days", "read everything you saved, including private items", "revoke a token in Settings", "copy the image to our storage"]) expect(text).toContain(fact);
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id)).toEqual([]);
});
it("is linked from the footer", async () => {
  mount("/", h(Footer));
  expect(screen.getByRole("link", { name: "Privacy" }).getAttribute("href")).toBe("/privacy");
});
it("is linked from signup in a new tab, so the form is kept", async () => {
  mount("/signup");
  const link = await screen.findByRole("link", { name: /How Archive handles your data/ });
  expect(link.getAttribute("href")).toBe("/privacy"); expect(link.getAttribute("target")).toBe("_blank");
});
