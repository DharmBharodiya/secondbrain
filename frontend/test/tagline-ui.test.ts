import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, type ReactNode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fill } from "./fill";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import SignupPage from "../src/pages/SignupPage";
import Settings from "../src/components/Settings";
import Dashboard from "../src/pages/Dashboard";
import { ApiError, request } from "../src/api/client";
import { contentData } from "../src/api/contentCache";

vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
let client: QueryClient;
beforeEach(() => {
  localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["user", "synthetic"], { user: { username: "Owner", sharedQuote: "Photography" } });
  client.setQueryData(["userContent", "synthetic"], contentData([]));
  client.setQueryData(["starredContent", "synthetic"], contentData([]));
  client.setQueryData(["boardSharing", "synthetic"], { enabled: true, path: "/brain/board" });
  vi.mocked(request).mockImplementation(() => new Promise(() => {}));
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.clearAllMocks(); });
function mount(element: ReactNode) { return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element)))); }
it.each([["Signup", () => h(SignupPage)], ["Settings", () => h(Settings, { username: "Owner" })]] as const)("%s explains the optional public tagline with a limit and counter", async (_name, element) => {
  mount(element()); const user = userEvent.setup();
  const input = screen.getByLabelText("Board tagline (optional)") as HTMLInputElement;
  expect(input.required).toBe(false); expect(input.maxLength).toBe(120);
  expect(input.placeholder).toBe("e.g. Things I'm learning about photography");
  expect(screen.getByText("Shown publicly on your shared board.")).toBeTruthy();
  await fill(user, input, "Photography"); expect(screen.getByText("11/120")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "What is this?" }));
  expect(screen.getByRole("dialog").textContent).toContain("Never put a password or private information here.");
});
it("keeps the signup tagline separate from credentials and permits omission", async () => {
  mount(h(SignupPage)); const user = userEvent.setup();
  const tagline = screen.getByLabelText("Board tagline (optional)");
  expect(tagline.closest("fieldset")?.contains(screen.getByLabelText("Password"))).toBe(false);
  await fill(user, screen.getByLabelText("Username"), "Owner"); await fill(user, screen.getByLabelText("Password"), "synthetic-password");
  await user.click(screen.getByRole("button", { name: "Sign Up" }));
  expect(JSON.parse(vi.mocked(request).mock.calls[0][1]!.body as string).sharedQuote).toBe("");
});
it("keeps the tagline field and its explanation off the dashboard", () => {
  mount(h(Dashboard));
  expect(screen.queryByText("Board tagline (optional)")).toBeNull();
  expect(document.querySelector('[name="sharedQuote"]')).toBeNull();
  expect(screen.queryByText("Shown publicly on your shared board.")).toBeNull();
  expect(screen.queryByRole("button", { name: "What is this?" })).toBeNull();
});
it.each([["Photography", "“Photography”"], ["", "No tagline"], ["   ", "No tagline"], [undefined, "No tagline"]])("sums up the tagline %j on one truncating line", (sharedQuote, text) => {
  client.setQueryData(["user", "synthetic"], { user: { username: "Owner", sharedQuote } });
  mount(h(Dashboard));
  const links = screen.getAllByRole("button", { name: "Edit in Settings" });
  expect(links).toHaveLength(1);
  const summary = links[0].previousElementSibling!;
  expect(summary.textContent).toBe(`Board tagline: ${text}`);
  expect(summary.classList.contains("truncate")).toBe(true);
  expect(links[0].closest(".dashboard-share-feedback")).toBeTruthy();
});
it("does not claim there is no tagline before the profile has loaded", () => {
  client.removeQueries({ queryKey: ["user"] });
  mount(h(Dashboard));
  expect(screen.queryByText("No tagline")).toBeNull();
});
it("opens Settings at the tagline field, and returns focus on close", async () => {
  const scrolled: Element[] = [];
  Element.prototype.scrollIntoView = function () { scrolled.push(this); };
  try {
    mount(h(Dashboard)); const user = userEvent.setup();
    // The second opening finds the Settings code already loaded, which changes the order focus moves in.
    for (const opening of [1, 2]) {
      await user.click(screen.getByRole("button", { name: "Edit in Settings" }));
      const input = await screen.findByLabelText("Board tagline (optional)");
      await waitFor(() => expect(document.activeElement).toBe(input));
      expect(scrolled).toHaveLength(opening);
      expect(scrolled.at(-1)!.contains(input)).toBe(true);
      await user.keyboard("{Escape}");
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit in Settings" })));
    }
  } finally { Reflect.deleteProperty(Element.prototype, "scrollIntoView"); }
});
it("saves the new tagline, and starts at the top when Settings is opened the usual way", async () => {
  const scrolled: Element[] = [];
  Element.prototype.scrollIntoView = function () { scrolled.push(this); };
  try {
    mount(h(Dashboard)); const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Edit in Settings" })); await screen.findByLabelText("Board tagline (optional)");
    vi.mocked(request).mockImplementation(async path => path === "/user" ? { user: { username: "Owner", sharedQuote: "Film cameras" } } : { message: "Saved." });
    await fill(user, screen.getByLabelText("Board tagline (optional)"), "Film cameras");
    await user.click(screen.getByRole("button", { name: "Update Quote" }));
    expect(request).toHaveBeenCalledWith("/user/quote", expect.objectContaining({ method: "PUT", body: JSON.stringify({ sharedQuote: "Film cameras" }) }));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Edit in Settings" })));
    expect(await screen.findByText("“Film cameras”")).toBeTruthy();
    // Opening Settings the usual way afterwards starts at the top.
    await user.click(screen.getAllByRole("button", { name: /settings/i }).find(button => button.textContent !== "Edit in Settings")!);
    await screen.findByLabelText("Board tagline (optional)");
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(scrolled).toHaveLength(1);
  } finally { Reflect.deleteProperty(Element.prototype, "scrollIntoView"); }
});
it.each([["Signup", () => h(SignupPage), "Sign Up"], ["Settings", () => h(Settings, { username: "Owner" }), "Update Quote"]] as const)("%s shows the safe password-match error", async (_name, element, button) => {
  const message = "Your tagline can't be the same as your password.";
  vi.mocked(request).mockRejectedValue(new ApiError(400, "tagline_matches_password", message));
  mount(element()); const user = userEvent.setup();
  if (_name === "Signup") {
    await fill(user, screen.getByLabelText("Username"), "Owner");
    await fill(user, screen.getByLabelText("Password"), "synthetic-password");
  }
  await fill(user, screen.getByLabelText("Board tagline (optional)"), "synthetic-password");
  await user.click(screen.getByRole("button", { name: button }));
  expect(await screen.findByText(message)).toBeTruthy();
});
it("allows removing the optional tagline in Settings", async () => {
  mount(h(Settings, { username: "Owner" }));
  await userEvent.setup().click(screen.getByRole("button", { name: "Update Quote" }));
  expect(request).toHaveBeenCalledWith("/user/quote", expect.objectContaining({ body: JSON.stringify({ sharedQuote: "" }) }));
});
