import { expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import Navbar2 from "../src/components/Navbar2";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("removes the scroll listener from its original element when the ref changes", async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  const original = document.createElement("div");
  const replacement = document.createElement("div");
  const add = vi.spyOn(original, "addEventListener");
  const remove = vi.spyOn(original, "removeEventListener");
  const ref = { current: original };
  try {
    await act(async () => root.render(createElement(MemoryRouter, null,
      createElement(Navbar2, { scrollElement: ref }))));
    const listener = add.mock.calls.find(([event]) => event === "scroll")![1];
    ref.current = replacement;
    await act(async () => root.unmount());
    expect(remove).toHaveBeenCalledWith("scroll", listener);
  } finally {
    vi.restoreAllMocks();
    container.remove();
  }
});
