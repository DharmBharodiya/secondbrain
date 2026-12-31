import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { TokenSummary } from "../../backend/src/shared/tokens";
import { AuthProvider } from "../src/Context/AuthProvider";
import ConnectedApps from "../src/components/tokens/ConnectedApps";
import { ApiError, request } from "../src/api/client";
import { fill } from "./fill";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));

const secret = `arc_${"s".repeat(43)}`, createdAt = "2026-01-15T10:00:00.000Z";
const summary = (values: Partial<TokenSummary>): TokenSummary => ({ id: "one", name: "Laptop", prefix: "arc_Ab3d", scopes: ["read"], createdAt, lastUsedAt: null, expiresAt: null, ...values });
let client: QueryClient, stored: TokenSummary[], fail: Partial<Record<string, ApiError>>;
beforeEach(() => {
  localStorage.setItem("token", "synthetic"); stored = []; fail = {};
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(request).mockImplementation(async (path, options) => {
    const method = options?.method ?? "GET";
    if (fail[method]) throw fail[method];
    if (method === "POST") {
      const details = summary({ id: "new", prefix: secret.slice(0, 8), ...JSON.parse(options!.body as string) });
      stored = [details, ...stored]; return { token: secret, details };
    }
    if (method === "DELETE") { stored = stored.filter(({ id }) => path !== `/tokens/${id}`); return { message: "Token revoked." }; }
    return { tokens: stored };
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.clearAllMocks(); });
const mount = () => { const user = userEvent.setup(); return { user, ...render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(ConnectedApps)))) }; };
const sent = (method: string) => vi.mocked(request).mock.calls.filter(([, options]) => options?.method === method);
const createButton = () => screen.getByRole("button", { name: "Create token" }) as HTMLButtonElement;

it("creates a read-only token by default, shows it once with a warning, and then forgets it", async () => {
  const { user } = mount(); const writeText = vi.spyOn(navigator.clipboard, "writeText");
  expect(await screen.findByText("No apps are connected.")).toBeTruthy(); expect(createButton().disabled).toBe(true);
  await fill(user, screen.getByRole("textbox", { name: "App name" }), "  Claude Code "); await user.click(createButton());
  expect((await screen.findByLabelText("New access token")).textContent).toBe(secret);
  expect(JSON.parse(sent("POST")[0]![1]!.body as string)).toEqual({ name: "Claude Code", scopes: ["read"], expiresAt: expect.any(String) });
  expect(screen.getByRole("alert").textContent).toContain("You won't see it again"); expect(screen.getByRole("alert").textContent).toContain("Treat it like a password");
  await user.click(screen.getByRole("button", { name: "Copy token" })); expect(writeText).toHaveBeenCalledWith(secret); expect(await screen.findByText("Copied.")).toBeTruthy();
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id)).toEqual([]);

  await user.click(screen.getByRole("button", { name: "I copied it" }));
  expect(document.body.textContent).not.toContain(secret); expect(await screen.findByRole("button", { name: "Revoke Claude Code" })).toBeTruthy();
  await waitFor(() => expect(JSON.stringify(client.getMutationCache().getAll().map(({ state }) => state))).not.toContain(secret));
  expect(JSON.stringify({ ...localStorage })).not.toContain(secret);
});
it("keeps no copy of the token once Settings is closed", async () => {
  const { user, unmount } = mount();
  await fill(user, screen.getByRole("textbox", { name: "App name" }), "App"); await user.click(createButton()); await screen.findByLabelText("New access token");
  unmount(); await waitFor(() => expect(client.getMutationCache().getAll()).toEqual([]));
});
const expiry = () => screen.getByRole("combobox", { name: "Expires" }) as HTMLSelectElement;
it("offers Never last", () => {
  mount(); expect([...expiry().options].map(option => option.text)).toEqual(["In 30 days", "In 90 days", "In 1 year", "Never"]);
});
// The second round starts from the default again, so no choice carries over to the next token.
it.each([["In 30 days", 30], ["In 1 year", 365], ["Never", null]] as const)("expires in 90 days unless another choice is made: %s", async (chosen, chosenDays) => {
  const { user } = mount();
  for (const [choice, days] of [[chosen, chosenDays], [null, 90]] as const) {
    expect(expiry().selectedOptions[0]!.text).toBe("In 90 days");
    if (choice) await user.selectOptions(expiry(), choice);
    await fill(user, screen.getByRole("textbox", { name: "App name" }), "App"); await user.click(createButton());
    await user.click(await screen.findByRole("button", { name: "I copied it" }));
    const { expiresAt, neverExpires } = JSON.parse(sent("POST").at(-1)![1]!.body as string);
    if (days) expect(Math.round((Date.parse(expiresAt) - Date.now()) / 86_400_000)).toBe(days);
    expect({ hasDate: !!expiresAt, neverExpires }).toEqual({ hasDate: !!days, neverExpires: days ? undefined : true });
  }
});
it("asks for save access only when chosen", async () => {
  const { user } = mount();
  await fill(user, screen.getByRole("textbox", { name: "App name" }), "App"); await user.click(screen.getByRole("radio", { name: "Read and save new items" }));
  await user.click(createButton());
  expect((await screen.findByRole("alert")).textContent).toContain("read and add to");
  const { scopes } = JSON.parse(sent("POST")[0]![1]!.body as string);
  expect(scopes).toEqual(["read", "write"]);
});
it("lists what each token can do and when it was used, and revokes after confirmation", async () => {
  stored = [summary({ scopes: ["read", "write"], lastUsedAt: new Date().toISOString() }), summary({ id: "two", name: "Old", expiresAt: createdAt })];
  const { user } = mount(); const rows = await screen.findAllByRole("listitem");
  for (const fact of ["Laptop", "arc_Ab3d…", "Read and save", "Created: Jan 15, 2026", "Last used: Today"]) expect(rows[0]!.textContent).toContain(fact);
  for (const fact of ["Read only", "Last used: Never", "Expired: Jan 15, 2026"]) expect(rows[1]!.textContent).toContain(fact);
  await user.click(screen.getByRole("button", { name: "Revoke Laptop" }));
  let dialog = within(await screen.findByRole("dialog", { name: "Revoke token" })); expect(dialog.getByRole("heading", { name: "Revoke Laptop?" })).toBeTruthy();
  await user.click(dialog.getByRole("button", { name: "Cancel" })); expect(sent("DELETE")).toEqual([]);
  await user.click(screen.getByRole("button", { name: "Revoke Laptop" })); dialog = within(await screen.findByRole("dialog", { name: "Revoke token" }));
  await user.click(dialog.getByRole("button", { name: "Revoke token" }));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Revoke Laptop" })).toBeNull());
  expect(sent("DELETE").map(([path]) => path)).toEqual(["/tokens/one"]); expect(screen.queryByRole("dialog")).toBeNull(); expect(screen.getByRole("button", { name: "Revoke Old" })).toBeTruthy();
});
it("shows errors where they happen", async () => {
  stored = [summary({})]; const { user } = mount(); await screen.findByRole("button", { name: "Revoke Laptop" });
  fail = { POST: new ApiError(409, "too_many_tokens", "You can have at most 10 active tokens."), DELETE: new ApiError(0, "network_error", "Unable to connect.") };
  await fill(user, screen.getByRole("textbox", { name: "App name" }), "App"); await user.click(createButton());
  expect((await screen.findByRole("alert")).textContent).toContain("at most 10"); expect((screen.getByRole("textbox", { name: "App name" }) as HTMLInputElement).value).toBe("App");
  await user.click(screen.getByRole("button", { name: "Revoke Laptop" })); const dialog = within(await screen.findByRole("dialog"));
  await user.click(dialog.getByRole("button", { name: "Revoke token" })); expect((await dialog.findByRole("alert")).textContent).toBe("Unable to connect.");
});
it("offers another try when the list cannot be loaded", async () => {
  fail = { GET: new ApiError(500, "internal", "Server error.") }; const { user } = mount();
  const retry = await screen.findByRole("button", { name: "Try again" }); fail = {}; await user.click(retry); expect(await screen.findByText("No apps are connected.")).toBeTruthy();
});
it("gives the exact command for Claude Code with the API's address and no real token", async () => {
  const { user } = mount(); const writeText = vi.spyOn(navigator.clipboard, "writeText");
  const command = 'claude mcp add --transport http archive http://localhost:8000/api/v1/mcp --header "Authorization: Bearer <your token>"';
  expect(screen.getByLabelText("Command to connect Claude Code").textContent).toBe(command);
  await user.click(screen.getByRole("button", { name: "Copy command" })); expect(writeText).toHaveBeenCalledWith(command);
});
