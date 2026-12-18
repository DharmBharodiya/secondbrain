import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import LoginPage from "../src/pages/LoginPage";
import SignupPage from "../src/pages/SignupPage";
import ContentForm from "../src/components/ContentForm";
import EditContent from "../src/components/EditContent";
import Settings from "../src/components/Settings";
import ChatPage from "../src/pages/ChatPage";
import CommentsPage from "../src/pages/CommentsPage";
import { request } from "../src/api/client";

vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks(); localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(request).mockImplementation(async (_path, options) => options?.method ? new Promise(() => {}) : { comments: [] });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); });
function mount(element: React.ReactNode) {
  return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element))));
}
it("Enter submits login", async () => {
  mount(h(LoginPage)); const user = userEvent.setup();
  await user.type(screen.getByPlaceholderText("Enter your username"), "owner");
  await user.type(screen.getByPlaceholderText("Enter your password"), "password{Enter}");
  await waitFor(() => expect(request).toHaveBeenCalledWith("/signin", expect.objectContaining({ method: "POST" })));
});
it.each([[false, "Error-free update", "text-green-600"], [true, "Saved successfully? No", "text-red-600"]] as const)(
  "edit feedback uses explicit status rather than message words (failure: %s)", async (failure, message, color) => {
    if (failure) vi.mocked(request).mockRejectedValue(new Error(message));
    else vi.mocked(request).mockResolvedValue({ message });
    mount(h(EditContent, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() }));
    const user = userEvent.setup();
    await user.type(screen.getByPlaceholderText("Give it a name.."), "Title");
    await user.click(screen.getByRole("button", { name: /update your neuron/ }));
    expect((await screen.findByText(message)).className).toContain(color);
  });
it.each([
  ["signup", () => h(SignupPage), "Sign Up", ["Enter your username", "Enter your password", "e.g. Things I'm learning about photography"]],
  ["add", () => h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() }), /add to your archive/, ["Give it a name.."]],
  ["edit", () => h(EditContent, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() }), /update your neuron/, ["Give it a name.."]],
  ["username", () => h(Settings, { username: "Old" }), "Update Username", ["Username"]],
  ["phrase", () => h(Settings, { username: "Old" }), "Update Quote", ["e.g. Things I'm learning about photography"]],
  ["password", () => h(Settings, { username: "Old" }), "Update Password", ["Old password", "New password", "Confirm new password"]],
  ["chat", () => h(ChatPage), "Ask", ["Enter your question..."]],
  ["comment", () => h(CommentsPage, { shareId: "board" }), "Post", ["Add a comment..."]],
] as const)("%s uses a form and sends only one request on double-click", async (name, element, buttonName, placeholders) => {
  mount(element()); const user = userEvent.setup();
  for (const placeholder of placeholders) {
    const input = screen.getByPlaceholderText(placeholder);
    await waitFor(() => expect((input as HTMLInputElement).disabled).toBe(false));
    await user.clear(input);
    await user.type(input, placeholder === "Old password" ? "old-password" : "new-value");
  }
  if (name === "add") await user.selectOptions(document.querySelector<HTMLSelectElement>('select[name="type"]')!, "youtube");
  const button = screen.getByRole("button", { name: buttonName });
  expect(button.closest("form")).toBeTruthy();
  await user.dblClick(button);
  await waitFor(() => expect(vi.mocked(request).mock.calls.filter(([, options]) => options?.method).length).toBe(1));
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(client.isMutating()).toBe(1);
});
