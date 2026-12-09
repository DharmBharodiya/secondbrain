import { afterEach, expect, it } from "vitest";
import { createElement as h } from "react";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { AuthProvider } from "../src/Context/AuthProvider";
import Hero from "../src/components/Hero";
afterEach(() => { cleanup(); localStorage.clear(); });
it.each(["light", "dark"])("renders only the %s hero source with responsive modern formats", theme => {
  localStorage.setItem("theme", theme);
  const { container } = render(h(AuthProvider, null, h(MemoryRouter, null, h(Hero))));
  const hero = container.querySelector('picture[data-image="' + (theme === "light" ? "solar2" : "solardark1") + '"]');
  expect(hero).toBeTruthy();
  expect(hero?.querySelector('source[type="image/avif"]')?.getAttribute("srcset")).toContain("1920w");
  expect(hero?.querySelector('source[type="image/webp"]')?.getAttribute("srcset")).toContain("1280w");
  expect(container.querySelector('picture[data-image="' + (theme === "light" ? "solardark1" : "solar2") + '"]')).toBeNull();
  expect(hero?.querySelector("img")?.getAttribute("fetchpriority")).toBe("high");
});
