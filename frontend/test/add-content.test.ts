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
const NativeURL = URL;
beforeEach(() => {
  vi.clearAllMocks(); localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  vi.mocked(request).mockResolvedValue({ message: "Content added." });
  vi.stubGlobal("URL", class extends NativeURL {
    static createObjectURL = vi.fn((file: File) => "blob:preview-" + file.name);
    static revokeObjectURL = vi.fn();
  });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.unstubAllGlobals(); });
function mount() {
  return render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() }))));
}
it("adds the entered title once without displaying a title warning after success resets the form", async () => {
  mount(); const user = userEvent.setup();
  await user.type(screen.getByRole("textbox", { name: "Title (optional - we'll fill it in)" }), "Entered title");
  await user.click(screen.getByText("More options"));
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
  expect(screen.getByRole("alert").textContent).toContain("Paste a link");
  fireEvent.reset(view.container.querySelector("form")!);
  expect(screen.queryByRole("alert")).toBeNull();
  await user.type(screen.getByRole("textbox", { name: "Title (optional - we'll fill it in)" }), "A title");
  await user.click(screen.getByText("More options"));
  await user.selectOptions(screen.getByRole("combobox", { name: "Content type" }), "quote");
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  await waitFor(() => expect(screen.getByText("Content added.")).toBeTruthy());
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.reset(view.container.querySelector("form")!);
  expect(screen.queryByText("Content added.")).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
});
it("always offers image upload; selecting a file switches type, previews it and uploads without a link", async () => {
  mount(); const user = userEvent.setup();
  const input = screen.getByLabelText("Upload an image") as HTMLInputElement;
  expect(input.accept).toBe("image/jpeg,image/png,image/webp,image/gif,image/avif");
  await user.click(screen.getByText("More options"));
  await user.selectOptions(screen.getByRole("combobox", { name: "Content type" }), "youtube");
  await user.upload(input, new File(["image"], "photo.png", { type: "image/png" }));
  expect((screen.getByRole("combobox", { name: "Content type" }) as HTMLSelectElement).value).toBe("image");
  expect(screen.getByText("photo.png")).toBeTruthy();
  expect(screen.getByRole("img", { name: "Preview of photo.png" }).getAttribute("src")).toBe("blob:preview-photo.png");
  await user.type(screen.getByRole("textbox", { name: "Title (optional - we'll fill it in)" }), "Photo");
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  await screen.findByText("Content added.");
  const data = vi.mocked(request).mock.calls[0][1]?.body as FormData;
  expect(data.get("type")).toBe("image"); expect((data.get("file") as File).name).toBe("photo.png");
  expect(data.get("link")).toBe("");
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-photo.png");
});
it("switching away from image clears the file and never sends the old file", async () => {
  mount(); const user = userEvent.setup();
  const input = screen.getByLabelText("Upload an image") as HTMLInputElement;
  await user.upload(input, new File(["image"], "photo.webp", { type: "image/webp" }));
  await user.click(screen.getByText("More options"));
  await user.selectOptions(screen.getByRole("combobox", { name: "Content type" }), "quote");
  expect(screen.queryByText("photo.webp")).toBeNull(); expect(input.files?.length).toBe(0);
  expect(screen.getByLabelText("Upload an image")).toBeTruthy();
  await user.type(screen.getByRole("textbox", { name: "Title (optional - we'll fill it in)" }), "Quote");
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  await screen.findByText("Content added.");
  expect((vi.mocked(request).mock.calls[0][1]?.body as FormData).has("file")).toBe(false);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-photo.webp");
});
it.each([
  ["large.png", "image/png", 10 * 1024 * 1024 + 1, /10 MB/],
  ["document.txt", "text/plain", 5, /JPEG, PNG, WebP, GIF or AVIF/],
] as const)("rejects %s before any request", async (name, type, size, error) => {
  mount(); const user = userEvent.setup({ applyAccept: false });
  await user.type(screen.getByRole("textbox", { name: "Title (optional - we'll fill it in)" }), "Title");
  await user.click(screen.getByText("More options"));
  await user.selectOptions(screen.getByRole("combobox", { name: "Content type" }), "quote");
  const file = new File([new Uint8Array(size)], name, { type });
  await user.upload(screen.getByLabelText("Upload an image"), file);
  expect(screen.getByRole("alert").textContent).toMatch(error);
  await user.click(screen.getByRole("button", { name: /add to your archive/ }));
  expect(screen.getByRole("alert").textContent).toMatch(error);
  expect(request).not.toHaveBeenCalled(); expect(URL.createObjectURL).not.toHaveBeenCalled();
});
it("revokes object URLs on replacement, remove and unmount", async () => {
  const view = mount(); const user = userEvent.setup(); const input = screen.getByLabelText("Upload an image");
  await user.upload(input, new File(["a"], "a.png", { type: "image/png" }));
  await user.upload(input, new File(["b"], "b.png", { type: "image/png" }));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-a.png");
  await user.click(screen.getByRole("button", { name: "Remove selected image" }));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-b.png");
  expect(screen.queryByRole("img", { name: /Preview of/ })).toBeNull();
  await user.upload(input, new File(["c"], "c.png", { type: "image/png" }));
  view.unmount(); expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-c.png");
});
