import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ContextType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AuthContext } from "../src/Context/AuthContext";
import CommentsPage from "../src/pages/CommentsPage";
import { fetchComments } from "../src/services/ContentService";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../src/Context/AuthContext", async () => {
  const { createContext } = await import("react");
  return { AuthContext: createContext({ token: null, theme: "light" }) };
});
vi.mock("../src/services/ContentService", () => ({
  fetchComments: vi.fn(),
  postComment: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.mocked(fetchComments).mockResolvedValue({
    comments: [{
      _id: "comment-id", comment: "Public board comment", userId: "synthetic-user",
      shareId: "enabled", createdAt: "2026-01-01T00:00:00Z",
    }],
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

async function renderComments(token: string | null) {
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(
      AuthContext.Provider,
      { value: { token, theme: "light" } as ContextType<typeof AuthContext> },
      createElement(CommentsPage, { shareId: "enabled" }),
    )));
  });
}

describe("S08 comments caller compatibility", () => {
  it.each([null, "synthetic-test-token"])(
    "reads comments while keeping posting login-gated (token: %s)", async (token) => {
      await renderComments(token);
      expect(fetchComments).toHaveBeenCalledWith(token ?? "", "enabled");
      expect(container.textContent).toContain("Public board comment");
      expect(container.querySelector("input")?.disabled).toBe(!token);
      expect(container.querySelector("button")?.disabled).toBe(!token);
    },
  );

  it.each([null, "synthetic-test-token"])(
    "shows read failures instead of comments (token: %s)", async (token) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.mocked(fetchComments).mockRejectedValue(new Error("Board not found"));
      await renderComments(token);
      expect(container.textContent).toContain("Failed to load comments");
      expect(container.textContent).not.toContain("Public board comment");
    },
  );
});
