import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../src/Context/AuthProvider";
import Settings from "../src/components/Settings";
import { useFetchUser } from "../src/hooks/useContentQueries";
import { ApiError, request } from "../src/api/client";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
let client: QueryClient;
let saved: boolean;
beforeEach(() => {
  localStorage.setItem("token", "synthetic"); saved = true;
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  vi.mocked(request).mockImplementation(async (_path, options) => {
    if (options?.method !== "PUT") return { user: { _id: "owner", username: "Owner", aiFeaturesEnabled: saved } };
    saved = JSON.parse(options.body as string).aiFeaturesEnabled; return { message: "Saved." };
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.clearAllMocks(); });
function Panel() { const { data } = useFetchUser("synthetic"); return h(Settings, { username: "Owner", aiFeaturesEnabled: data?.user?.aiFeaturesEnabled }); }
const mount = () => render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(Panel))));
const toggle = () => screen.getByRole("checkbox", { name: "Use AI features" }) as HTMLInputElement;

it("waits for the saved choice, then turns AI features off and on", async () => {
  mount(); const user = userEvent.setup();
  expect(toggle().disabled).toBe(true);
  await waitFor(() => expect(toggle().disabled).toBe(false)); expect(toggle().checked).toBe(true);
  for (const enabled of [false, true]) {
    await user.click(toggle());
    expect(request).toHaveBeenLastCalledWith("/user/ai-features", expect.objectContaining({ method: "PUT", body: JSON.stringify({ aiFeaturesEnabled: enabled }) }));
    await waitFor(() => expect(toggle().disabled).toBe(false)); expect(toggle().checked).toBe(enabled);
    expect(screen.getByRole("status").textContent).toBe("Saved.");
  }
});
it("shows the error and the server's value when saving fails", async () => {
  mount(); await waitFor(() => expect(toggle().disabled).toBe(false));
  vi.mocked(request).mockRejectedValueOnce(new ApiError(429, "rate_limited", "Too many requests."));
  await userEvent.setup().click(toggle());
  expect((await screen.findByRole("alert")).textContent).toBe("Too many requests.");
  await waitFor(() => expect(toggle().checked).toBe(true));
});
it("explains in plain words what is sent, to whom, and what turning it off does", async () => {
  mount(); await userEvent.setup().click(screen.getByRole("button", { name: "What do AI features send?" }));
  expect(screen.getByRole("dialog", { name: "AI features" }).textContent).toContain("Search by meaning and Ask Archive send your saved text (titles, notes, tags, page descriptions) and your questions to Google's Gemini API. We use Gemini's free tier, so Google may use this content to improve its products. Turn this off to keep your saves out of AI features; normal search still works.");
});
