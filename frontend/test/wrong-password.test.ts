import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../src/Context/AuthProvider";
import Settings from "../src/components/Settings";
import { configureUnauthorized } from "../src/api/client";
import { fill } from "./fill";
afterEach(() => { cleanup(); localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it.each([
  [403, "wrong_password", "Your old password is incorrect. Your password was not changed."],
  [429, "rate_limited", "Too many attempts to change your password. Wait 15 minutes and try again."],
])("explains a %i (%s) and keeps the user signed in", async (status, code, message) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  localStorage.setItem("token", "synthetic");
  const logOut = vi.fn();
  const release = configureUnauthorized({ logOut, clear: vi.fn(), navigate: vi.fn() });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { code, message: "Server wording." } }), { status })));
  render(h(QueryClientProvider, { client: new QueryClient() }, h(AuthProvider, null, h(Settings, { username: "Owner" }))));
  const user = userEvent.setup(); const old = screen.getByLabelText("Old password") as HTMLInputElement;
  await fill(user, old, "wrong-password");
  for (const label of ["New password", "Confirm new password"]) await fill(user, screen.getByLabelText(label), "changed-password");
  await user.click(screen.getByRole("button", { name: "Update Password" }));
  expect((await screen.findByRole("alert")).textContent).toBe(message);
  expect(logOut).not.toHaveBeenCalled(); expect(localStorage.getItem("token")).toBe("synthetic"); expect(old.value).toBe("wrong-password");
  release();
});
