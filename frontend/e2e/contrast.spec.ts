import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import type { RunOptions } from "axe-core";
import { mockApi } from "./mockApi";

const phone = { width: 390, height: 844 }, desktop = { width: 1280, height: 800 };
// Text scrolled out of sight inside a panel is not measured, so these fit everything on screen.
const tallPhone = { width: 390, height: 3000 }, tallDesktop = { width: 1280, height: 3000 };
const themes = ["light", "dark"] as const;
type Scene = [name: string, viewport: typeof phone, path: string, prepare: (page: Page) => Promise<void>, scope?: string];

const dialog = "[role=dialog]";
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const openMenu = async (page: Page) => { await button(page, "Open menu").click(); await expect(page.getByRole("dialog", { name: "Navigation" })).toBeVisible(); };
const loaded = async (page: Page) => { await expect(page.getByRole("heading", { name: "Owner's Dashboard" })).toBeVisible(); await expect(page.locator("article")).toHaveCount(3); };
const heading = (name: string | RegExp) => async (page: Page) => { await expect(page.getByRole("heading", { name }).first()).toBeVisible(); };
const openSettings = async (page: Page) => {
  await loaded(page); await button(page, "Edit in Settings").click();
  await expect(page.getByRole("heading", { name: "Delete account" })).toBeAttached(); await expect(button(page, "Revoke Old laptop")).toBeAttached();
};
const openAsk = async (page: Page) => { await loaded(page); await button(page, "Ask Archive").click(); await expect(page.getByRole("textbox", { name: "Ask about your saved items" })).toBeVisible(); };
const openAnswer = async (page: Page) => {
  await openAsk(page); await page.getByRole("textbox", { name: "Ask about your saved items" }).fill("What about light?"); await button(page, "Ask").click();
  await expect(page.getByRole("list", { name: "Sources" })).toBeVisible();
};
const openPalette = async (page: Page) => { await loaded(page); await button(page, "Command palette").click(); await expect(page.getByRole("option", { name: "Library" })).toBeVisible(); };
const openRevisit = async (page: Page) => {
  await loaded(page); await openMenu(page); await button(page, /^Revisit/).click();
  await expect(button(page, "Let go: A note about light")).toBeVisible();
};
const openDetails = async (page: Page) => { await loaded(page); await button(page, "Open A note about light").click(); await expect(page.getByTestId("content-detail")).toBeVisible(); };
const pasteLink = async (page: Page) => { await loaded(page); await button(page, "Add content").click(); await page.getByLabel("Paste a link or write a note").fill("https://example.com/light.jpg"); };
const openTrails = async (page: Page) => { await loaded(page); await openMenu(page); await button(page, "Trails").click(); await expect(button(page, "Learning to see light")).toBeVisible(); };
const openTrail = (title: string) => async (page: Page) => { await openTrails(page); await button(page, title).click(); await expect(page.getByRole("list", { name: "Steps in order" }).getByRole("listitem")).toHaveCount(3); };

/** The picker is directly beside the search field, as high as it is, and round. The field gives way when there is little room. */
const searchRow = async (page: Page, name: string) => {
  const field = (await page.getByRole("searchbox").boundingBox())!, picker = (await button(page, name).boundingBox())!, next = (await button(page, "Search").boundingBox())!;
  expect([picker.y, picker.height, picker.width]).toEqual([field.y, field.height, field.height]); expect(picker.x).toBeCloseTo(field.x + field.width, 0);
  expect(next.y + next.height / 2).toBeCloseTo(picker.y + picker.height / 2, 0); expect(next.x + next.width).toBeLessThanOrEqual(page.viewportSize()!.width);
};
const openPicker = async (page: Page) => { await loaded(page); await button(page, "Filter by color").click(); await expect(page.getByRole("slider", { name: "Hue" })).toBeVisible(); };

const scenes: Scene[] = [
  ["dashboard, phone", tallPhone, "/dashboard", async page => { await loaded(page); await searchRow(page, "Filter by color"); }],
  ["dashboard, desktop", tallDesktop, "/dashboard", async page => { await loaded(page); await button(page, "folders").click(); await button(page, "images").click(); await searchRow(page, "Filter by color"); }],
  // The button without a color is in the two dashboard scenes.
  ["color filter, phone", tallPhone, "/dashboard?color=white", async page => {
    await loaded(page); await expect(button(page, "Remove color filter: White")).toBeVisible(); await searchRow(page, "Filter by color: White, change");
  }],
  ["color filter, desktop, color from an item", tallDesktop, "/dashboard", async page => {
    await openDetails(page); await button(page, /^Find items with the color #ff7a00/).click(); await expect(button(page, "Remove color filter: #ff7a00")).toBeVisible(); await searchRow(page, "Filter by color: #ff7a00, change");
  }],
  ["color filter, desktop, nothing found", desktop, "/dashboard", async page => {
    await page.route(/\/content\?.*color=/, route => route.fulfill({ json: { contents: [], nextCursor: null } }));
    await loaded(page); await openPicker(page); await page.getByRole("textbox", { name: "Hex color" }).fill("#ff7a00"); await page.keyboard.press("Escape");
    // Text that flows through the columns of the list has one box in each of them.
    const message = page.getByText("Nothing with this color. Items without an image have no colors."); await expect(message).toBeVisible();
    expect(await message.evaluate(element => element.getClientRects().length)).toBe(1);
  }],
  ["color picker, phone", phone, "/dashboard", openPicker, dialog],
  ["color picker, desktop, with a color and an error", desktop, "/dashboard", async page => {
    await openPicker(page); const field = page.getByRole("textbox", { name: "Hex color" });
    await field.fill("#ff7a00"); await expect(button(page, "Clear")).toBeVisible(); await expect(page).toHaveURL(/\?color=%23ff7a00$/);
    await field.fill("#ff7a0"); await field.press("Enter"); await expect(page.getByText("Use a color like #ff7a00.")).toBeVisible();
  }, dialog],
  ["mobile menu", phone, "/dashboard", async page => { await loaded(page); await openMenu(page); for (const badge of ["inbox-badge", "revisit-badge"]) await expect(page.getByRole("dialog").getByTestId(badge)).toBeVisible(); }, dialog],
  ["mobile menu, folder chosen", phone, "/dashboard", async page => {
    await loaded(page); await openMenu(page); await button(page, "folders").click(); await button(page, "images").click();
    await openMenu(page); await button(page, "folders").click(); await button(page, "twitter").hover();
  }, dialog],
  ["mobile menu, Inbox open", phone, "/dashboard", async page => { await loaded(page); await openMenu(page); await button(page, /^Inbox/).click(); await openMenu(page); }, dialog],
  ["mobile menu, Revisit open and hovered", phone, "/dashboard", async page => { await openRevisit(page); await openMenu(page); await button(page, /^Revisit/).hover(); }, dialog],
  ["mobile menu, starred open and settings hovered", phone, "/dashboard", async page => {
    await loaded(page); await openMenu(page); await button(page, "starred").click(); await openMenu(page); await button(page, "settings").hover();
  }, dialog],
  ["Settings, phone", tallPhone, "/dashboard", openSettings, dialog],
  ["Settings, desktop, with an error", tallDesktop, "/dashboard", async page => { await openSettings(page); await button(page, "Update Username").click(); await expect(page.getByRole("alert")).toBeVisible(); }, dialog],
  ["Settings, new token", tallPhone, "/dashboard", async page => {
    await openSettings(page); await page.getByRole("textbox", { name: "App name" }).fill("Claude Desktop"); await button(page, "Create token").click();
    await expect(page.getByLabel("New access token")).toBeVisible(); await button(page, "Copy command").click();
  }, dialog],
  ["Settings, revoke token", tallPhone, "/dashboard", async page => { await openSettings(page); await button(page, "Revoke Old laptop").click(); await expect(page.getByRole("heading", { name: "Revoke Old laptop?" })).toBeVisible(); }, `${dialog}:last-of-type`],
  ["Settings, delete account", tallPhone, "/dashboard", async page => { await openSettings(page); await button(page, "Delete account").click(); await expect(page.getByRole("heading", { name: "Delete your account?" })).toBeVisible(); }, `${dialog}:last-of-type`],
  ["Revisit", tallPhone, "/dashboard", openRevisit],
  ["Revisit, item let go", tallPhone, "/dashboard", async page => { await openRevisit(page); await button(page, "Let go: A note about light").click(); await expect(button(page, "Make private too")).toBeVisible(); await expect(page.getByTestId("revisit-toast")).toContainText("still on your public board and in 2 public trails"); }],
  ["mobile menu, Trails open", phone, "/dashboard", async page => { await openTrails(page); await openMenu(page); }, dialog],
  ["Trails", tallPhone, "/dashboard", async page => { await openTrails(page); await button(page, "New trail").click(); await expect(page.getByRole("textbox", { name: "Title of the new trail" })).toBeVisible(); }],
  ["trail editor, phone", tallPhone, "/dashboard", openTrail("Learning to see light")],
  ["trail editor, published, with a preview", tallPhone, "/dashboard", async page => { await openTrail("Better photographs")(page); await button(page, "Preview").click(); await expect(page.getByText("Look twice.")).toBeVisible(); }],
  ["trail editor, desktop, step removed and title missing", tallDesktop, "/dashboard", async page => {
    await loaded(page); await button(page, "Trails").click(); await button(page, "Learning to see light").click();
    await page.route("**/trails/one/steps", route => route.fulfill({ status: 500, json: { error: { code: "internal", message: "Server error." } } }));
    await page.getByRole("textbox", { name: "Title", exact: true }).fill(""); await button(page, "Remove from trail: An article").click(); await expect(button(page, "Undo")).toBeVisible();
    await expect(button(page, "Save again")).toBeVisible();
  }],
  ["trail editor, make items public", phone, "/dashboard", async page => { await openTrail("Learning to see light")(page); await button(page, "Make them public").click(); await expect(button(page, "Make public and publish")).toBeVisible(); }, dialog],
  ["trail editor, delete", phone, "/dashboard", async page => { await openTrail("Learning to see light")(page); await button(page, "Delete this trail").click(); await expect(page.getByRole("heading", { name: "Delete this trail?" })).toBeVisible(); }, dialog],
  ["trail editor, add items", phone, "/dashboard", async page => { await openTrail("Learning to see light")(page); await button(page, "Add items").click(); await expect(page.getByText("Already in this trail").first()).toBeVisible(); }, dialog],
  ["add to trail", phone, "/dashboard", async page => { await openDetails(page); await button(page, "Add to trail").click(); await page.getByRole("combobox", { name: "Trail" }).selectOption("new"); await expect(page.getByRole("textbox", { name: "Title of the new trail" })).toBeVisible(); }, `${dialog}:last-of-type`],
  ["public trail, phone", tallPhone, "/t/public-trail", heading("Learning to see light")],
  ["public trail, desktop", tallDesktop, "/t/public-trail", heading("Learning to see light")],
  ["public trail, private", phone, "/t/private-trail", heading("This trail is private")],
  ["Ask, empty", phone, "/dashboard", openAsk, dialog],
  ["Ask, answered", desktop, "/dashboard", openAnswer, dialog],
  ["Ask, conversations", phone, "/dashboard", async page => { await openAnswer(page); await button(page, "Conversations").click(); await expect(page.getByRole("list", { name: "Conversations" })).toBeVisible(); }, dialog],
  ["command palette", desktop, "/dashboard", openPalette, dialog],
  ["command palette, results", phone, "/dashboard", async page => { await openPalette(page); await page.getByRole("combobox").fill("light"); await expect(page.getByRole("option", { name: /An article/ })).toBeVisible(); }, dialog],
  ["Inbox", tallPhone, "/dashboard", async page => { await loaded(page); await openMenu(page); await button(page, /^Inbox/).click(); await expect(button(page, "Mark as seen: An article")).toBeVisible(); }],
  ["item details", tallDesktop, "/dashboard", async page => { await openDetails(page); const colors = page.getByRole("group", { name: "Colors in the image" }); await expect(colors.getByRole("button")).toHaveCount(3); await expect(page.getByRole("link", { name: "example.com", exact: true })).toBeVisible(); await expect(colors.getByTitle("Too small to search")).toBeVisible(); }, dialog],
  ["item details, phone", tallPhone, "/dashboard", openDetails, dialog],
  ["edit item", tallPhone, "/dashboard", async page => { await openDetails(page); await button(page, "Edit content").click(); await expect(button(page, /update your neuron/)).toBeVisible(); }, `${dialog}:last-of-type`],
  ["add item", tallPhone, "/dashboard", async page => { await loaded(page); await button(page, "Add content").click(); await expect(button(page, /add to your archive/)).toBeVisible(); }, dialog],
  ["add item, image link", tallPhone, "/dashboard", async page => {
    await pasteLink(page); await expect(page.getByLabel("Detected kind")).toHaveText("Image");
    const preview = page.getByRole("img", { name: "Preview of the linked image" }); await expect.poll(() => preview.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }, dialog],
  ["add item, image that cannot be copied", tallPhone, "/dashboard", async page => {
    await page.route("**/content/check-image", route => route.fulfill({ json: { isImage: false, url: null, reason: "the image is larger than 10 MB", matches: [] } }));
    await pasteLink(page); await expect(page.getByText("This will be saved as a link, because the image is larger than 10 MB.")).toBeVisible();
  }, dialog],
  ["add item, checking an image", tallPhone, "/dashboard", async page => {
    await page.route("**/content/check-image", () => { /* Never answers. */ });
    await pasteLink(page); await expect(page.getByText("Checking whether this is an image...")).toBeVisible();
  }, dialog],
  ["home", desktop, "/", heading(/Your second brain/)],
  ["home, scrolled", desktop, "/", async page => { await heading(/Your second brain/)(page); await page.mouse.wheel(0, 900); await expect(page.locator(".fixed.backdrop-blur-sm")).toBeVisible(); }, ".fixed.backdrop-blur-sm"],
  ["home, phone menu", phone, "/", async page => { await openMenu(page); }, dialog],
  ["info", desktop, "/info/Explore", heading(/Explore/)],
  ["unknown info", phone, "/info/unknown", heading("Topic not found")],
  ["privacy", phone, "/privacy", heading("Privacy")],
  ["not found", phone, "/missing", heading("404")],
  ["shared board", phone, "/brain/board", async page => { await expect(page.getByRole("region", { name: "Trails" }).getByRole("link")).toBeVisible(); }],
  ["shared board comments", phone, "/brain/board", async page => { await button(page, "Comments").click(); await expect(page.getByText("Nice board")).toBeVisible(); }, dialog],
  ["login, with an error", phone, "/login", async page => { await button(page, "Log In").click(); await expect(page.getByText("Username is required")).toBeVisible(); }],
  ["signup", phone, "/signup", heading("Create your archive")],
];

// Measures one-digit badges and the star, which axe skips by default. axe-core reads "checks", but its types leave it out.
const axeOptions = { checks: { "color-contrast": { options: { ignoreLength: true, ignoreUnicode: false } } } } as RunOptions;

/** axe only measures text. Icons need 3:1, and so do the borders that show where a color swatch or its text field ends. */
async function faintShapes(page: Page, scope: string) {
  return page.locator(scope).locator("svg, [data-swatch], .color-popover input").evaluateAll(icons => {
    const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    // Paints the colors on top of each other, which also converts oklch() and transparency.
    const paint = (colors: string[]) => {
      context.fillStyle = "#fff"; context.fillRect(0, 0, 1, 1);
      for (const color of colors) { context.fillStyle = color; context.fillRect(0, 0, 1, 1); }
      const [r, g, b] = [...context.getImageData(0, 0, 1, 1).data].map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    return icons.filter(icon => icon.checkVisibility()).flatMap(icon => {
      const behind: string[] = [];
      for (let element = icon.parentElement; element; element = element.parentElement) behind.unshift(getComputedStyle(element).backgroundColor);
      const a = paint(behind), b = paint([...behind, icon instanceof SVGElement ? getComputedStyle(icon).color : getComputedStyle(icon).borderTopColor]);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      return ratio < 3 ? [`${icon.getAttribute("class")}: ${ratio.toFixed(2)}`] : [];
    });
  });
}

for (const theme of themes) test.describe(theme, () => {
  // The system prefers the other theme, so styles that follow it instead of the app's own setting fail.
  test.use({ colorScheme: theme === "dark" ? "light" : "dark", contextOptions: { reducedMotion: "reduce" } });
  for (const [name, viewport, path, prepare, scope = "body"] of scenes) test(name, async ({ page }) => {
    const unexpected = await mockApi(page);
    await page.setViewportSize(viewport);
    await page.addInitScript(({ theme, token }) => { localStorage.setItem("theme", theme); if (token) localStorage.setItem("token", token); }, { theme, token: path.startsWith("/dashboard") ? "synthetic" : "" });
    await page.goto(path);
    await prepare(page);
    await page.evaluate(() => document.fonts.ready);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${theme}-${name.replace(/\W+/g, "-")}.png` });

    const { violations, passes, incomplete } = await new AxeBuilder({ page }).include(scope)
      .options(axeOptions).withRules(["color-contrast"]).analyze();
    const unsure = incomplete.flatMap(({ nodes }) => nodes), invisible = unsure.filter(({ any }) => any[0]?.data?.messageKey === "equalRatio");
    const describe = ({ html, any }: (typeof unsure)[number]) => `${any[0]?.message} ${html.slice(0, 160)}`;
    // axe is "unsure" about text in exactly the background color, in case that is on purpose. Here it never is.
    expect.soft([...violations.flatMap(({ nodes }) => nodes), ...invisible].map(describe)).toEqual([]);
    expect.soft(passes.flatMap(({ nodes }) => nodes).length, "axe measured some text").toBeGreaterThan(0);
    for (const node of unsure.filter(node => !invisible.includes(node))) test.info().annotations.push({ type: "not measured", description: describe(node) });
    if (path.startsWith("/dashboard") || scope === dialog) expect.soft(await faintShapes(page, scope)).toEqual([]);
    expect(unexpected).toEqual([]);
  });
});
