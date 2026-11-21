import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { render, screen, cleanup, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import { request, ApiError } from "../src/api/client";
import type { ContentItem } from "../src/api/types";
vi.mock("../src/api/client", async (original) => ({
  ...await original<typeof import("../src/api/client")>(), request: vi.fn(),
}));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
let client: QueryClient;
let content: ContentItem;
let failVisibility: ((error: Error) => void) | undefined;
beforeEach(() => {
  vi.clearAllMocks(); failVisibility = undefined;
  localStorage.setItem("token", "synthetic-token");
  content = { _id: "item", userId: "owner", title: "Original title", type: "default", link: "", notes: "Notes", tags: [], imageUrl: "", createdAt: "2026-01-01", sharing: "private" };
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["userContent", "synthetic-token"], [content]);
  client.setQueryData(["starredContent", "synthetic-token"], []);
  client.setQueryData(["user", "synthetic-token"], { user: { _id: "owner", username: "Owner", sharedQuote: "Quote" } });
  client.setQueryData(["boardSharing", "synthetic-token"], { enabled: false, path: null });
  vi.mocked(request).mockImplementation(async (path, options) => {
    if (path === "/content" && !options?.method) return { contents: [content] };
    if (path === "/star") return { starredPosts: [] };
    if (path === "/content/item" && options?.method === "PUT") {
      content = { ...content, ...JSON.parse(options.body as string) };
      return { message: "Updated." };
    }
    if (path === "/brain/make-public") return new Promise((_resolve, reject) => { failVisibility = reject; });
    throw new Error(`Unexpected mock request: ${path}`);
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); });
function mount() {
  return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, h(Dashboard)))));
}
async function openDetail() {
  const user = userEvent.setup();
  const view = mount();
  await user.click(view.container.querySelector(".break-inside-avoid")!);
  const heading = screen.getByRole("heading", { name: "Original title" });
  return { user, detail: heading.closest(".grid-cols-2") as HTMLElement };
}
it("editing the title updates the open detail without refreshing the page", async () => {
  const { user, detail } = await openDetail();
  const buttons = within(detail).getAllByRole("button");
  await user.click(buttons[buttons.length - 1]);
  const input = screen.getByDisplayValue("Original title");
  await user.clear(input); await user.type(input, "Updated title");
  await user.click(screen.getByRole("button", { name: /update your neuron/ }));
  expect(await screen.findByRole("heading", { name: "Updated title" })).toBeTruthy();
});
it("visibility updates both caches optimistically and rolls back on failure", async () => {
  const { user, detail } = await openDetail();
  await user.click(within(detail).getByRole("button", { name: "private" }));
  await waitFor(() => expect(client.getQueryData<ContentItem[]>(["userContent", "synthetic-token"])![0].sharing).toBe("public"));
  await waitFor(() => expect(failVisibility).toBeDefined());
  failVisibility!(new ApiError(500, "internal", "Visibility failed"));
  await waitFor(() => expect(within(detail).getByRole("button", { name: "private" })).toBeTruthy());
  expect(screen.getByRole("alert").textContent).toContain("Visibility failed");
});
