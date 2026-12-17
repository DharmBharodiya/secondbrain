import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../src/Context/AuthProvider";
import ContentForm from "../src/components/ContentForm";
import { request } from "../src/api/client";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks(); localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  vi.mocked(request).mockResolvedValue({ message: "Content added." });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); });
function mount() {
  return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() }))));
}
it("adds the entered title once without displaying a title warning after success resets the form", async () => {
  mount(); const user = userEvent.setup();
  await user.type(screen.getByRole("textbox", { name: "Give it a name.." }), "Entered title");
  await user.selectOptions(screen.getByRole("combobox", { name: "Content type" }), "youtube");
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  await screen.findByText("Content added.");
  expect(screen.queryByText(/please enter (a )?title/i)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
  const body = vi.mocked(request).mock.calls[0][1]?.body as FormData;
  expect(body.get("title")).toBe("Entered title");
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  expect(screen.queryByText(/please enter (a )?title/i)).toBeNull();
  expect(request).toHaveBeenCalledTimes(1);
});
it("validates only on submit and clears validation after success or a reset", async () => {
  const view = mount(); const user = userEvent.setup();
  expect(screen.queryByText(/please enter (a )?title/i)).toBeNull();
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  expect(screen.getByRole("alert").textContent).toContain("Please enter a title");
  fireEvent.reset(view.container.querySelector("form")!);
  expect(screen.queryByRole("alert")).toBeNull();
  await user.type(screen.getByRole("textbox", { name: "Give it a name.." }), "A title");
  await user.selectOptions(screen.getByRole("combobox", { name: "Content type" }), "quote");
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Content added."));
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.reset(view.container.querySelector("form")!);
  expect(screen.queryByRole("status")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});
