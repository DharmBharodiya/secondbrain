import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h, useContext, useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import { AuthContext } from "../src/Context/AuthContext";
import ContentForm from "../src/components/ContentForm";
import EditContent from "../src/components/EditContent";
import { request } from "../src/api/client";
import type { ContentItem } from "../src/api/types";
vi.mock("../src/api/client", async original => ({ ...await original<typeof import("../src/api/client")>(), request: vi.fn() }));
let client: QueryClient;
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  localStorage.setItem("token", "synthetic");
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.mocked(request).mockResolvedValue({ message: "Saved." });
});
afterEach(() => { cleanup(); client.clear(); localStorage.clear(); vi.clearAllMocks(); });
const mount = (element: React.ReactNode) => render(h(QueryClientProvider, { client }, h(AuthProvider, null, h(MemoryRouter, null, element))));
const capture = () => { const close = vi.fn(); mount(h(ContentForm, { handleClick: vi.fn(), contentFormOpenFunction: close })); return close; };
const chip = (name: string) => screen.getByRole("button", { name });
const why = () => screen.queryByLabelText("Why? (optional)") as HTMLInputElement | null;
const body = (method: string) => vi.mocked(request).mock.calls.find(([, options]) => options?.method === method)![1]!.body;

it("offers labelled chips that work by keyboard, select one at a time and toggle off", async () => {
  capture(); const user = userEvent.setup();
  const group = screen.getByRole("group", { name: "What is this for? (optional)" });
  expect([...group.querySelectorAll("button")].map(button => button.textContent)).toEqual(["To learn", "To try", "Inspiration", "Reference", "To share"]);
  chip("To learn").focus(); await user.keyboard(" "); expect(chip("To learn").getAttribute("aria-pressed")).toBe("true");
  await user.tab(); expect(document.activeElement).toBe(chip("To try")); await user.keyboard("{Enter}");
  expect(chip("To learn").getAttribute("aria-pressed")).toBe("false"); expect(chip("To try").getAttribute("aria-pressed")).toBe("true");
  await user.keyboard("{Enter}"); expect(chip("To try").getAttribute("aria-pressed")).toBe("false");
});
it("asks why only after a chip is chosen, with a counter, limit and explanation", async () => {
  capture(); const user = userEvent.setup(); expect(why()).toBeNull();
  await user.click(chip("To try")); expect(why()!.maxLength).toBe(140);
  await user.type(why()!, "for work"); expect(screen.getByText("8/140")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "What is this?" }));
  expect(screen.getByRole("dialog").textContent).toContain("This helps Archive bring the item back at the right time. Example: 'for my portfolio redesign'.");
  await user.keyboard("{Escape}"); await user.click(chip("Reference")); expect(why()!.value).toBe("for work");
  await user.click(chip("Reference")); expect(why()).toBeNull();
});
it.each([[true, "learn", "for work"], [false, null, null]] as const)("capture sends the intent and why only when chosen (%s)", async (choose, intent, reason) => {
  const close = capture(); fireEvent.change(screen.getByLabelText("Paste a link or write a note"), { target: { value: "A note" } });
  fireEvent.click(chip("To learn")); fireEvent.change(why()!, { target: { value: " for work " } });
  if (!choose) fireEvent.click(chip("To learn"));
  fireEvent.click(screen.getByRole("button", { name: /add to your archive/ }));
  await waitFor(() => expect(close).toHaveBeenCalledWith(false));
  const sent = body("POST") as FormData; expect(sent.get("intent")).toBe(intent); expect(sent.get("why")).toBe(reason);
});
const saved: ContentItem = { _id: "item", title: "Saved", type: "note", link: "", notes: "", tags: [], imageUrl: "", sharing: "private", createdAt: "2026-01-01", updatedAt: "2026-01-01", intent: "learn", why: "for work" };
function Edit() {
  const { setEditData } = useContext(AuthContext); const [ready, setReady] = useState(false);
  return ready ? h(EditContent, { handleClick: vi.fn(), contentFormOpenFunction: vi.fn() }) : h("button", { onClick: () => { setEditData(saved); setReady(true); } }, "start");
}
it.each([
  ["changes only the intent", () => fireEvent.click(chip("To share")), { intent: "share" }],
  ["changes only the why", () => fireEvent.change(why()!, { target: { value: "for home" } }), { why: "for home" }],
  ["clears both", () => fireEvent.click(chip("To learn")), { intent: null, why: null }],
  ["clears the why", () => fireEvent.change(why()!, { target: { value: " " } }), { why: null }],
  ["leaves both out when untouched", () => {}, {}],
])("editing %s", async (_name, change, expected) => {
  mount(h(Edit)); fireEvent.click(chip("start"));
  expect(chip("To learn").getAttribute("aria-pressed")).toBe("true"); expect(why()!.value).toBe("for work");
  change(); fireEvent.click(screen.getByRole("button", { name: /update your neuron/ }));
  await waitFor(() => expect(request).toHaveBeenCalled());
  expect(JSON.parse(body("PUT") as string)).toEqual({ title: "Saved", link: null, type: "note", tags: null, notes: null, ...expected });
});
it("has no axe violations with the why field open", async () => {
  capture(); fireEvent.click(chip("To learn"));
  const { violations } = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(violations.filter(v => v.impact === "serious" || v.impact === "critical").map(v => v.id)).toEqual([]);
});
