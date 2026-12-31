import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, StrictMode } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { BrowserRouter } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../src/Context/AuthProvider";
import App from "../src/App";
// Loads the lazy routes up front, so that a slow first import does not count against a test's timeout.
import "../src/pages/HomePage";
import "../src/pages/Dashboard";
import "../src/components/Settings";
import { fill } from "./fill";

Element.prototype.scrollIntoView = vi.fn();
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
type Reply = { status: number; body: object };
let client: QueryClient;
let deletion: () => Reply | Promise<Reply>;
let calls: { path: string; method: string; body: unknown; authorization: string | null }[];
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  localStorage.setItem("token", "synthetic"); localStorage.setItem("theme", "dark");
  window.history.replaceState(null, "", "/dashboard");
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  calls = []; deletion = () => ({ status: 202, body: { message: "Closed." } });
  // The real client runs, so its sign-out on a 401 is covered too.
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit = {}) => {
    const path = new URL(input).pathname.replace("/api/v1", ""), method = init.method ?? "GET";
    calls.push({ path, method, body: init.body ? JSON.parse(init.body as string) : undefined, authorization: new Headers(init.headers).get("Authorization") });
    const reply: Reply = method === "DELETE" ? await deletion()
      : { status: 200, body: { contents: [], nextCursor: null, count: 0, enabled: false, path: null, user: { _id: "owner", username: "Owner", aiFeaturesEnabled: true } } };
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  }));
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); window.history.replaceState(null, "", "/"); vi.restoreAllMocks(); });

const deletions = () => calls.filter(call => call.method === "DELETE");
async function openSettings() {
  render(h(StrictMode, null, h(QueryClientProvider, { client }, h(AuthProvider, null, h(BrowserRouter, null, h(App))))));
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Edit in Settings" }));
  const heading = await screen.findByRole("heading", { name: "Delete account" });
  return { user, section: heading.closest("section")! };
}
async function openDialog() {
  const { user, section } = await openSettings();
  await user.click(within(section).getByRole("button", { name: "Delete account" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Delete account" }));
  return { user, dialog, password: dialog.getByLabelText("Your password"), phrase: dialog.getByLabelText(/^Type delete my account/), submit: dialog.getByRole("button", { name: "Permanently delete" }) as HTMLButtonElement };
}

it("is the last Settings section, says what is deleted, and links to the export", async () => {
  const { user, section } = await openSettings();
  expect(section.parentElement!.lastElementChild).toBe(section);
  for (const fact of ["everything you saved", "uploaded images", "stars", "comments", "public board", "can't be undone"]) expect(section.textContent).toContain(fact);
  await user.click(within(section).getByRole("link", { name: "Export my data" }));
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Export my data" }));
  expect(window.location.pathname + window.location.hash).toBe("/dashboard");
});
it("needs a password and the exact phrase, and cancelling sends nothing", async () => {
  const { user, dialog, password, phrase, submit } = await openDialog();
  expect(submit.disabled).toBe(true);
  await fill(user, password, "test-password"); expect(submit.disabled).toBe(true);
  await fill(user, phrase, "delete my"); expect(submit.disabled).toBe(true);
  await user.keyboard("{Enter}");
  await user.paste(" account"); expect(submit.disabled).toBe(false);
  await user.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog", { name: "Delete account" })).toBeNull();
  expect(deletions()).toEqual([]);
});
it("has no serious axe violations in the dialog", async () => {
  await openDialog(); const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id)).toEqual([]);
});
it("shows a wrong password in the dialog and keeps the user signed in", async () => {
  deletion = () => ({ status: 403, body: { error: { code: "wrong_password", message: "Password is incorrect." }, message: "Password is incorrect." } });
  const { user, dialog, password, phrase, submit } = await openDialog();
  await fill(user, password, "wrong-password"); await fill(user, phrase, "delete my account"); await user.click(submit);
  expect((await dialog.findByRole("alert")).textContent).toBe("Password is incorrect.");
  expect(localStorage.getItem("token")).toBe("synthetic"); expect(window.location.pathname).toBe("/dashboard");
  expect(submit.disabled).toBe(false);
});
it("signs out, clears caches and confirms on the home page", async () => {
  let finish!: (reply: Reply) => void;
  deletion = () => new Promise(resolve => { finish = resolve; });
  const { user, password, phrase, submit } = await openDialog();
  await fill(user, password, "test-password"); await fill(user, phrase, "delete my account");
  expect(client.getQueryCache().getAll().length).toBeGreaterThan(0);
  await user.click(submit); await user.keyboard("{Enter}");
  await waitFor(() => expect(submit.disabled).toBe(true));
  expect(deletions()).toEqual([{ path: "/user", method: "DELETE", body: { password: "test-password", confirmation: "delete my account" }, authorization: "Bearer synthetic" }]);
  const before = calls.length;
  finish({ status: 202, body: { message: "Closed." } });
  expect(await screen.findByText(/Your account has been deleted/)).toBeTruthy();
  expect(window.location.pathname).toBe("/");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getAllByRole("link", { name: "Log in" }).length).toBeGreaterThan(0);
  expect(localStorage.getItem("token")).toBeNull(); expect(localStorage.getItem("theme")).toBe("dark");
  expect(client.getQueryCache().getAll()).toEqual([]); expect(client.getMutationCache().getAll()).toEqual([]);
  // Nothing is requested again with the revoked token, which would redirect to /login.
  expect(calls).toHaveLength(before);
});
it("shows no confirmation on an ordinary visit to the home page", async () => {
  window.history.replaceState(null, "", "/");
  render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(BrowserRouter, null, h(App)))));
  await screen.findAllByRole("button", { name: "Toggle theme" });
  expect(screen.queryByText(/account has been deleted/)).toBeNull();
});
