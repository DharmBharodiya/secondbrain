import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import ContentForm from "../src/components/ContentForm";
import ContentCard from "../src/components/Dashboard/ContentCard";
import Dashboard from "../src/pages/Dashboard";
import { request } from "../src/api/client";
import { contentData } from "../src/api/contentCache";
import { afterDelay } from "./delay";
import type { ContentItem, ImageCheck } from "../src/api/types";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));

const link = "https://example.com/photo", source = "https://images.example.com/photo.jpg";
const data = `data:image/png;base64,${btoa("image")}`;
const item: ContentItem = { _id: "saved", title: "Sunset", type: "image", link: "", notes: "", tags: [], imageUrl: "https://res.cloudinary.com/test/image/upload/v1/a.png", sharing: "private", createdAt: "2025-03-04T12:00:00.000Z", updatedAt: "2025-03-04T12:00:00.000Z" };
const image: ImageCheck = { isImage: true, url: source, reason: null, matches: [] }, notImage: ImageCheck = { isImage: false, url: null, reason: null, matches: [] };
let client: QueryClient, check: () => Promise<unknown>, matches: ContentItem[], result: object;
beforeEach(() => {
  localStorage.setItem("token", "synthetic"); check = async () => image; matches = []; result = { message: "Content added.", contentId: "new" };
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:preview", revokeObjectURL: () => {} }));
  vi.mocked(request).mockImplementation(async (path, options) => path === "/content/check-image" ? check() : path.startsWith("/content/lookup") ? { matches }
    : path === "/content" && options?.method === "POST" ? result : path.startsWith("/star") ? { starredPosts: [], nextCursor: null } : { contents: [], nextCursor: null });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); client.clear(); localStorage.clear(); vi.clearAllMocks(); });
const mount = (element: React.ReactNode) => render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element))));
const form = (initialValue = "") => { const close = vi.fn(); mount(h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: close, initialValue })); return close; };
const field = () => screen.getByLabelText("Paste a link or write a note") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const enter = (value: string) => afterDelay(400, () => type(value));
const paste = (element: Element, text: string) => fireEvent.paste(element, { clipboardData: { getData: () => text } });
const kind = () => screen.getByLabelText("Detected kind").textContent;
const calls = (path: string, method?: string) => vi.mocked(request).mock.calls.filter(call => call[0].startsWith(path) && (!method || call[0] === path && call[1]?.method === method));
const submit = () => fireEvent.click(screen.getByRole("button", { name: /add to your archive/ }));
const posted = async () => { await waitFor(() => expect(calls("/content", "POST")).toHaveLength(1)); return calls("/content", "POST")[0]![1]!.body as FormData; };

it("shows that it is checking, then the image and its type, and leaves the type to the server", async () => {
  let answer!: (value: ImageCheck) => void; check = () => new Promise(resolve => { answer = resolve; });
  const close = form(); await enter(link); expect(await screen.findByText("Checking whether this is an image...")).toBeTruthy(); await waitFor(() => expect(calls("/content/check-image")).toHaveLength(1)); expect(kind()).toBe("Website");
  await act(async () => answer(image));
  const preview = await screen.findByRole("img", { name: "Preview of the linked image" });
  expect(preview.getAttribute("src")).toBe(source); expect(preview.getAttribute("referrerpolicy")).toBe("no-referrer"); expect(kind()).toBe("Image"); expect(screen.queryByText(/Checking/)).toBeNull();
  fireEvent.error(preview); expect(screen.getByText("No preview, but this image can be saved.")).toBeTruthy();
  submit(); const body = await posted(); expect(body.get("link")).toBe(link); expect(body.has("type")).toBe(false);
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
});
it("checks once, 400 ms after the last change, and not for known sites, notes or another chosen type", async () => {
  vi.useFakeTimers(); form();
  for (const value of ["https://youtu.be/dQw4w9WgXcQ", "A note", link + " and a note"]) { type(value); await act(() => vi.advanceTimersByTimeAsync(1000)); }
  expect(calls("/content/check-image")).toHaveLength(0);
  type(link); await act(() => vi.advanceTimersByTimeAsync(399)); expect(calls("/content/check-image")).toHaveLength(0);
  await act(() => vi.advanceTimersByTimeAsync(2000)); expect(calls("/content/check-image").map(([, options]) => JSON.parse(String(options!.body)))).toEqual([{ link }]);
});
it("says before saving why an image will be a link, and closes after saving", async () => {
  check = async () => ({ ...notImage, reason: "the image is larger than 10 MB" }); result = { message: "Saved as a link, because the image is larger than 10 MB.", reason: "the image is larger than 10 MB" };
  const close = form(); await enter(link); expect(await screen.findByText("This will be saved as a link, because the image is larger than 10 MB.")).toBeTruthy(); expect(kind()).toBe("Website");
  submit(); await waitFor(() => expect(close).toHaveBeenCalledWith(false));
});
it("stays open to say why, if the reason only came up while saving", async () => {
  result = { message: "Saved as a link, because the copy could not be stored.", reason: "the copy could not be stored" };
  const close = form(); await enter(link); await screen.findByRole("img", { name: "Preview of the linked image" }); submit();
  expect(await screen.findByText("Saved as a link, because the copy could not be stored.")).toBeTruthy(); expect(close).not.toHaveBeenCalled();
});
it.each([["fails", async () => { throw new Error("offline"); }], ["never answers", () => new Promise(() => {})], ["finds an ordinary page", async () => notImage]])("saving works when the check %s", async (_name, answer) => {
  check = answer; const close = form(); await enter(link); await waitFor(() => expect(calls("/content/check-image")).toHaveLength(1));
  expect(kind()).toBe("Website"); expect(screen.queryByRole("alert")).toBeNull(); submit(); await waitFor(() => expect(close).toHaveBeenCalledWith(false));
});
it("notices the same image saved from another address", async () => {
  check = async () => ({ ...image, matches: [item] }); form(); await enter(link);
  expect((await screen.findByRole("status", { name: "Already saved" })).textContent).toContain("You saved this on Mar 4, 2025");
});
it("uploads pasted image data as a file, and looks it up by its content", async () => {
  matches = [item]; form(); paste(field(), data);
  expect(kind()).toBe("Image"); expect(field().value).toBe(""); expect(screen.getByRole("img", { name: "Preview of pasted-image.png" })).toBeTruthy();
  expect(await screen.findByRole("status", { name: "Already saved" })).toBeTruthy(); expect(calls("/content/lookup")[0]![0]).toMatch(/\?hash=[a-f\d]{64}$/); expect(calls("/content/check-image")).toHaveLength(0);
  submit(); const body = await posted(), file = body.get("file") as File;
  expect([file.name, file.type, file.size]).toEqual(["pasted-image.png", "image/png", 5]); expect([body.get("type"), body.get("sourceKind"), body.get("link"), body.has("text")]).toEqual(["image", "pasted-image", "", false]);
});
it("does not mark a chosen file as pasted", async () => {
  form(); paste(field(), data); fireEvent.change(screen.getByLabelText("Upload an image"), { target: { files: [new File(["x"], "mine.png", { type: "image/png" })] } });
  submit(); const body = await posted(); expect((body.get("file") as File).name).toBe("mine.png"); expect(body.has("sourceKind")).toBe(false);
});
it.each([["data:image/svg+xml;base64,PHN2Zz4=", "SVG images can't be copied"], ["data:image/png;base64,***", "incomplete or damaged"]])("explains why %s cannot be saved", (text, reason) => {
  form(); paste(field(), text); expect(screen.getByText(new RegExp(reason))).toBeTruthy(); expect(kind()).toBe("Note");
});
it("opens the form with image data pasted on the dashboard", async () => {
  client.setQueryData(["user", "synthetic"], { user: { username: "Owner" } }); client.setQueryData(["boardSharing", "synthetic"], { enabled: false, path: null });
  client.setQueryData(["userContent", "synthetic"], contentData([])); client.setQueryData(["starredContent", "synthetic"], contentData([]));
  mount(h(Dashboard)); paste(document.body, data);
  expect(await screen.findByRole("dialog", { name: "Add content" })).toBeTruthy(); expect(screen.getByRole("img", { name: "Preview of pasted-image.png" })).toBeTruthy(); expect(field().value).toBe("");
});
it.each([[source, "images.example.com"], [null, null], ["javascript:alert(1)", null]])("shows the source %s of an image", (sourceUrl, name) => {
  mount(h(ContentCard, { content: { ...item, sourceUrl }, setcardopen: vi.fn(), onOpenItem: vi.fn(), onPickColor: vi.fn() }));
  const found = name ? screen.getByRole("link", { name }) : null;
  if (found) expect([found.getAttribute("href"), found.getAttribute("target"), found.getAttribute("rel")]).toEqual([source, "_blank", "noopener noreferrer"]); else expect(screen.queryByText(/Source/)).toBeNull();
});
