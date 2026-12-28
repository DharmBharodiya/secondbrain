import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, createElement as h, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AuthContext } from "../src/Context/AuthContext";
import ChatPage from "../src/pages/ChatPage";
import { ChatWithAI } from "../src/services/ContentService";
import { ApiError } from "../src/api/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
vi.mock("../src/services/ContentService", () => ({ ChatWithAI: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let container: HTMLDivElement;
let unmounted: boolean;
beforeEach(async () => {
  vi.clearAllMocks(); unmounted = false;
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { mutations: { retry: false } } }) }, h(AuthContext.Provider, {
    value: { token: "synthetic-token", theme: "light" } as ContextType<typeof AuthContext>,
  }, h(ChatPage)))));
  await act(async () => {
    const input = container.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "A question");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
});
afterEach(async () => { if (!unmounted) await act(async () => root.unmount()); container.remove(); });
it.each([
  [new ApiError(429, "rate_limited", "Quota"), "Too many requests"],
  [new ApiError(503, "provider_busy", "Busy"), "AI service is busy"],
  [new ApiError(503, "ai_unavailable", "AI features are turned off for your account. You can turn them on in Settings."), "You can turn them on in Settings."],
  [new ApiError(0, "network_error", "Offline"), "Network error"],
  [new Error("Unknown"), "Unable to get an answer"],
] as const)("clears Thinking after a request error and shows a specific message", async (error, message) => {
  vi.mocked(ChatWithAI).mockRejectedValueOnce(error);
  await act(async () => container.querySelector("button")!.click());
  expect(container.textContent).toContain(message);
  expect(container.textContent).not.toContain("Thinking...");
  expect(container.querySelector("input")!.disabled).toBe(false);
  expect(container.querySelector("button")!.disabled).toBe(false);
});
it("disables input while pending and renders Markdown outside a heading", async () => {
  let finish!: (result: { answer: string }) => void;
  vi.mocked(ChatWithAI).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await act(async () => container.querySelector("button")!.click());
  expect(container.textContent).toContain("Thinking...");
  expect(container.querySelector("input")!.disabled).toBe(true);
  expect(container.querySelector("button")!.disabled).toBe(true);
  await act(async () => finish({ answer: "**An answer**" }));
  expect(container.textContent).not.toContain("Thinking...");
  expect(container.querySelector("h1 p")).toBeNull();
  expect(container.querySelector("strong")?.textContent).toBe("An answer");
});
it("aborts the pending request when the panel unmounts", async () => {
  vi.mocked(ChatWithAI).mockReturnValueOnce(new Promise(() => {}));
  await act(async () => container.querySelector("button")!.click());
  const signal = vi.mocked(ChatWithAI).mock.calls[0]![2];
  expect(signal).toBeDefined();
  await act(async () => root.unmount()); unmounted = true;
  expect(signal!.aborted).toBe(true);
});
