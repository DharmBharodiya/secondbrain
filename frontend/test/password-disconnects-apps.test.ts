import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../src/Context/AuthProvider";
import Settings from "../src/components/Settings";
import { request } from "../src/api/client";
import { fill } from "./fill";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });

const details = { id: "one", name: "Laptop", prefix: "arc_Ab3d", scopes: ["read"], createdAt: "2026-01-15T10:00:00.000Z", lastUsedAt: null, expiresAt: null };
it.each([
  [true, "Password updated. Your connected apps were disconnected. Create new tokens to reconnect."],
  [false, "Password updated."],
])("after a password change with apps disconnected: %s, says so and shows the current tokens", async (appsDisconnected, message) => {
  localStorage.setItem("token", "old-session"); const secret = `arc_${"s".repeat(43)}`;
  vi.mocked(request).mockImplementation(async (path, options) => {
    if (path === "/password") return { message: "Password updated.", token: "new-session", appsDisconnected };
    if (options?.method === "POST") return { token: secret, details };
    return { tokens: options?.token === "new-session" ? [] : [details] };
  });
  render(h(QueryClientProvider, { client: new QueryClient() }, h(AuthProvider, null, h(Settings, { username: "Owner" }))));
  const user = userEvent.setup(); await screen.findByRole("button", { name: "Revoke Laptop" });
  await fill(user, screen.getByRole("textbox", { name: "App name" }), "Laptop"); await user.click(screen.getByRole("button", { name: "Create token" })); await screen.findByLabelText("New access token");
  await fill(user, screen.getByLabelText("Old password"), "old-password");
  for (const label of ["New password", "Confirm new password"]) await fill(user, screen.getByLabelText(label), "changed-password");
  await user.click(screen.getByRole("button", { name: "Update Password" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe(message));
  expect(localStorage.getItem("token")).toBe("new-session");
  expect(await screen.findByText("No apps are connected.")).toBeTruthy(); expect(document.body.textContent).not.toContain(secret);
});
