import { contentData, contentItems, type ContentData } from "../src/api/contentCache";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, Fragment, type ReactNode } from "react";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterDelay } from "./delay";
import { fill } from "./fill";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Dashboard from "../src/pages/Dashboard";
import Settings from "../src/components/Settings";
import { useFetchUser } from "../src/hooks/useContentQueries";
import { request, ApiError } from "../src/api/client";
import type { ContentItem, PublicBoard } from "../src/api/types";
vi.mock("../src/api/client", async (original) => ({
  ...await original<typeof import("../src/api/client")>(), request: vi.fn(),
}));
vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
let client: QueryClient;
let content: ContentItem;
let profile: { _id: string; username: string; sharedQuote: string };
let failVisibility: ((error: Error) => void) | undefined;
let failStar: ((error: Error) => void) | undefined;
let failDelete: ((error: Error) => void) | undefined;
let finishDelete: (() => void) | undefined;
let deleted: boolean;
beforeEach(() => {
  vi.clearAllMocks(); failVisibility = undefined; failStar = undefined;
  failDelete = undefined; finishDelete = undefined; deleted = false;
  localStorage.setItem("token", "synthetic-token");
  content = { _id: "item", title: "Original title", type: "default", link: "", notes: "Notes", tags: [], imageUrl: "", createdAt: "2026-01-01", updatedAt: "2026-01-01", sharing: "private" };
  profile = { _id: "owner", username: "Owner", sharedQuote: "Quote" };
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  client.setQueryData(["userContent", "synthetic-token"], contentData([content]));
  client.setQueryData(["starredContent", "synthetic-token"], contentData([]));
  client.setQueryData(["user", "synthetic-token"], { user: profile });
  client.setQueryData(["boardSharing", "synthetic-token"], { enabled: false, path: null });
  vi.mocked(request).mockImplementation(async (path, options) => {
    if (path === "/content" && !options?.method) return { contents: deleted ? [] : [content] };
    if (path === "/star") return { starredPosts: [] };
    if (path === "/user" && !options?.method) return { user: profile };
    if ((path === "/user" || path === "/user/quote") && options?.method === "PUT") {
      profile = { ...profile, ...JSON.parse(options.body as string) };
      return { message: "Updated." };
    }
    if (path === "/content/item" && options?.method === "PUT") {
      content = { ...content, ...JSON.parse(options.body as string) };
      content.tags ??= [];
      content.link ??= ""; content.notes ??= "";
      return { message: "Updated." };
    }
    if (path === "/content/item/visibility") return new Promise((_resolve, reject) => { failVisibility = reject; });
    if (path === "/star/item") return new Promise((_resolve, reject) => { failStar = reject; });
    if (path === "/content/item" && options?.method === "DELETE") return new Promise((resolve, reject) => {
      failDelete = reject;
      finishDelete = () => { deleted = true; resolve({ message: "Deleted." }); };
    });
    throw new Error(`Unexpected mock request: ${path}`);
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); });
function mount(element: ReactNode = h(Dashboard)) {
  return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element))));
}
async function openDetail() {
  const user = userEvent.setup();
  mount();
  await user.click(screen.getByRole("button", { name: "Open Original title" }));
  const heading = screen.getByRole("heading", { name: "Original title" });
  return { user, detail: heading.closest('[data-testid="content-detail"]') as HTMLElement };
}
it("editing the title updates the open detail without refreshing the page", async () => {
  const { user, detail } = await openDetail();
  await user.click(within(detail).getByRole("button", { name: "Edit content" }));
  const input = screen.getByDisplayValue("Original title");
  await user.clear(input); await fill(user, input, "Updated title");
  // The form stays open for a second to show that it saved.
  await afterDelay(1000, () => fireEvent.click(screen.getByRole("button", { name: /update your neuron/ })));
  expect(await within(detail).findByRole("heading", { name: "Updated title" })).toBeTruthy();
});
function ProfileSettings() {
  const { data } = useFetchUser("synthetic-token");
  return h(Fragment, null, h("h1", null, data?.user?.username),
    h("p", { "data-testid": "phrase" }, data?.user?.sharedQuote),
    h(Settings, { username: data?.user?.username ?? "" }));
}
it("sends explicit null when edit fields are emptied", async () => {
  const { user, detail } = await openDetail();
  const buttons = within(detail).getAllByRole("button");
  await user.click(buttons[buttons.length - 1]);
  await user.clear(screen.getByPlaceholderText("Add your thoughts.."));
  await user.click(screen.getByRole("button", { name: /update your neuron/ }));
  await waitFor(() => expect(vi.mocked(request).mock.calls.some(([path, options]) => path === "/content/item" && options?.method === "PUT" &&
    JSON.stringify(JSON.parse(options.body as string)) === JSON.stringify({ title: "Original title", link: null, type: "default", tags: null, notes: null }))).toBe(true));
});
it("shows populated tag names when opening a starred item", async () => {
  content.tags = [{ _id: "tag", title: "Readable tag" }];
  const user = userEvent.setup(); mount();
  act(() => {
    client.setQueryData(["userContent", "synthetic-token"], contentData([]));
    client.setQueryData(["starredContent", "synthetic-token"], contentData([content]));
  });
  await user.click(screen.getByRole("button", { name: "starred" }));
  await screen.findByRole("button", { name: "Open Original title" });
  await user.click(screen.getByRole("button", { name: "Open Original title" }));
  expect(await screen.findByText("Readable tag")).toBeTruthy();
});
it("username updates the displayed query-backed name without invalidating content", async () => {
  const invalidations = vi.spyOn(client, "invalidateQueries");
  client.setQueryData(["boardSharing", "synthetic-token"], { enabled: true, path: "/brain/owned" });
  client.setQueryData<PublicBoard>(["sharedContent", "owned"], { content: [], shareQuote: { username: "Owner", sharedQuote: "Quote" } });
  const user = userEvent.setup(); mount(h(ProfileSettings));
  const input = screen.getByPlaceholderText("Username");
  await user.clear(input); await fill(user, input, "New owner");
  await user.click(screen.getByRole("button", { name: "Update Username" }));
  expect(await screen.findByRole("heading", { name: "New owner" })).toBeTruthy();
  expect(client.getQueryData<PublicBoard>(["sharedContent", "owned"])?.shareQuote.username).toBe("New owner");
  expect(invalidations.mock.calls.some(([filters]) => ["userContent", "starredContent"].includes(String(filters?.queryKey?.[0])))).toBe(false);
});
it("share-phrase updates the displayed query-backed phrase", async () => {
  client.setQueryData(["boardSharing", "synthetic-token"], { enabled: true, path: "/brain/owned" });
  client.setQueryData<PublicBoard>(["sharedContent", "owned"], { content: [], shareQuote: { username: "Owner", sharedQuote: "Quote" } });
  const user = userEvent.setup(); mount(h(ProfileSettings));
  await fill(user, screen.getByPlaceholderText("e.g. Things I'm learning about photography"), "New phrase");
  await user.click(screen.getByRole("button", { name: "Update Quote" }));
  await waitFor(() => expect(screen.getByTestId("phrase").textContent).toBe("New phrase"));
  expect(client.getQueryData<PublicBoard>(["sharedContent", "owned"])?.shareQuote.sharedQuote).toBe("New phrase");
});
it("visibility updates both caches optimistically and rolls back on failure", async () => {
  const { user, detail } = await openDetail();
  await user.click(within(detail).getByRole("button", { name: "Toggle visibility" }));
  await waitFor(() => expect(contentItems(client.getQueryData<ContentData>(["userContent", "synthetic-token"]))![0].sharing).toBe("public"));
  await waitFor(() => expect(failVisibility).toBeDefined());
  failVisibility!(new ApiError(500, "internal", "Visibility failed"));
  await waitFor(() => expect(within(detail).getByRole("button", { name: "Toggle visibility" }).textContent).toContain("private"));
  expect(screen.getByRole("alert").textContent).toContain("Visibility failed");
});
it("star state follows updates to the starred query after mount", async () => {
  mount();
  const button = screen.getByText("★").closest("button")!;
  await act(async () => { client.setQueryData(["starredContent", "synthetic-token"], contentData([{ ...content, tags: [] }])); });
  await waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("true"));
});
it("an optimistic star toggle rolls back on an API error", async () => {
  const user = userEvent.setup(); mount();
  const button = screen.getByText("★").closest("button")!;
  await user.click(button);
  await waitFor(() => expect(contentItems(client.getQueryData<ContentData>(["starredContent", "synthetic-token"]))?.some(item => item._id === content._id)).toBe(true));
  await waitFor(() => expect(failStar).toBeDefined());
  await act(async () => failStar!(new ApiError(500, "internal", "Star failed")));
  await waitFor(() => expect(button.getAttribute("aria-pressed")).toBe("false"));
  expect((await screen.findByRole("alert")).textContent).toContain("Star failed");
});
it("failed deletion leaves the detail open with an error", async () => {
  const { user, detail } = await openDetail();
  await user.click(within(detail).getByRole("button", { name: "Delete content" }));
  expect(screen.getByRole("heading", { name: "Original title" })).toBeTruthy();
  await waitFor(() => expect(failDelete).toBeDefined());
  await act(async () => failDelete!(new ApiError(500, "internal", "Delete failed")));
  expect(screen.getByRole("heading", { name: "Original title" })).toBeTruthy();
  expect((await screen.findByRole("alert")).textContent).toContain("Delete failed");
});
it("successful deletion closes the detail only after the API succeeds", async () => {
  const { user, detail } = await openDetail();
  await user.click(within(detail).getByRole("button", { name: "Delete content" }));
  expect(screen.getByRole("heading", { name: "Original title" })).toBeTruthy();
  await waitFor(() => expect(finishDelete).toBeDefined());
  await act(async () => finishDelete!());
  await waitFor(() => expect(screen.queryByRole("heading", { name: "Original title" })).toBeNull());
  expect(contentItems(client.getQueryData<ContentData>(["userContent", "synthetic-token"]))).toEqual([]);
});
