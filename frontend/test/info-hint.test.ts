import { afterEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { InfoHint } from "../src/components/ui/InfoHint";
import Modal from "../src/components/ui/Modal";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });
function mount() { render(h("div", null, h(InfoHint, { title: "Public tagline" }, "Anyone can read this."), h("button", null, "Outside"))); }
it("opens on click with an accessible name and closes on Escape, restoring focus", async () => {
  mount(); const user = userEvent.setup(); const trigger = screen.getByRole("button", { name: "What is this?" });
  await user.click(trigger);
  expect(screen.getByRole("dialog", { name: "Public tagline" }).textContent).toContain("Anyone can read this.");
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});
it.each(["{Enter}", " "])("opens using %s and closes outside", async key => {
  mount(); const user = userEvent.setup(); const trigger = screen.getByRole("button", { name: "What is this?" });
  trigger.focus(); await user.keyboard(key); expect(screen.getByRole("dialog")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Outside" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});
it("passes axe with its popover open", async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  mount(); await userEvent.setup().click(screen.getByRole("button", { name: "What is this?" }));
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  expect(result.violations.map(v => v.id)).toEqual([]);
});
it("closes the nested popover before the Settings dialog and restores its trigger focus", async () => {
  render(h(Modal, { open: true, onOpenChange: vi.fn(), title: "Settings" }, h(InfoHint, { title: "Public tagline" }, "Public information")));
  const user = userEvent.setup(); const trigger = screen.getByRole("button", { name: "What is this?" });
  await user.click(trigger);
  expect(screen.getByRole("dialog", { name: "Public tagline" })).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Public tagline" })).toBeNull();
  expect(screen.getByRole("dialog", { name: "Settings" })).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(trigger));
});
