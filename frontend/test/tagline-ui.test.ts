import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, type ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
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
it("explains the public tagline in the existing dashboard sharing controls", async () => {
  mount(h(Dashboard));
  expect(screen.getByText("Board tagline (optional)")).toBeTruthy();
  expect(screen.getByText("Shown publicly on your shared board.")).toBeTruthy();
  await userEvent.setup().click(screen.getByRole("button", { name: "What is this?" }));
  expect(screen.getByRole("dialog").textContent).toContain("Anyone with your board link can see it.");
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
