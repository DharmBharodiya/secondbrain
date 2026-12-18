import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import SignupPage from "../src/pages/SignupPage";
import { request } from "../src/api/client";

vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
afterEach(() => { cleanup(); localStorage.clear(); vi.clearAllMocks(); });
it("keeps username, password and public tagline in their distinct signup request fields", async () => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  vi.mocked(request).mockImplementation(() => new Promise(() => {}));
  const { container } = render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(SignupPage)))));
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Username"), "synthetic-owner");
  await user.type(screen.getByLabelText("Password"), "synthetic-distinct-password");
  await user.type(container.querySelector<HTMLInputElement>('input[name="sharedQuote"]')!, "Photography notes, not a credential");
  await user.click(screen.getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(request).toHaveBeenCalledOnce());
  const [path, options] = vi.mocked(request).mock.calls[0];
  expect(path).toBe("/signup");
  const body = JSON.parse(options!.body as string);
  expect(body).toEqual({ username: "synthetic-owner", password: "synthetic-distinct-password", sharedQuote: "Photography notes, not a credential" });
  expect(body.sharedQuote).not.toBe(body.password);
  client.clear();
});
