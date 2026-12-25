import { expect, test, type Page } from "@playwright/test";
import { createAgency, signUp, uniqueEmail } from "./helpers";

const font = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontFamily);

test("English and Arabic each get their own fonts, and text boxes are 36 px tall", async ({ page }) => {
  await page.goto("/en/sign-in");
  expect(await font(page, "h1")).toMatch(/^"?Bricolage Grotesque/);
  expect(await font(page, "#email")).toMatch(/^"?Instrument Sans/);
  expect((await page.locator("#email").boundingBox())!.height).toBe(36);
  // An Arabic word on an English page comes before Arial's turn.
  const list = await font(page, "body");
  expect(list.indexOf("Arabic")).toBeGreaterThan(-1);
  expect(list.indexOf("Arabic")).toBeLessThan(list.indexOf("Fallback"));
  await page.goto("/ar/sign-in");
  expect(await font(page, "h1")).toMatch(/^"?IBM Plex Sans Arabic/);
});

test("the sign-in panel shows on wide screens only, says the right thing and stays dark in the light theme", async ({ page }) => {
  await page.goto("/en/sign-in");
  const panel = page.getByTestId("auth-panel");
  await expect(panel).toContainText("just as you left them.");
  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html.light")).toHaveCount(1);
  await expect(panel.getByTestId("growpin-mark")).toHaveCSS("color", "rgb(245, 239, 66)");
  await page.goto("/en/sign-up");
  await expect(panel).toContainText("Send it under your brand.");
  await page.setViewportSize({ width: 375, height: 800 });
  await expect(panel).toBeHidden();
  await expect(page.getByTestId("auth-card")).toBeVisible();
});

test("the password can be shown and hidden without sending the form", async ({ page }) => {
  await page.goto("/en/sign-in");
  const box = page.locator("#password");
  await box.fill("secret-words");
  await box.press("Tab");
  await expect(page.getByTestId("toggle-password")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(box).toHaveAttribute("type", "text");
  await expect(box).toHaveValue("secret-words");
  await page.getByTestId("toggle-password").click();
  await expect(box).toHaveAttribute("type", "password");
  await expect(page).toHaveURL(/\/en\/sign-in$/);
});

test("a page's title has its label, and a long name wraps on a phone", async ({ page }) => {
  await signUp(page, { name: "Look User", email: uniqueEmail("look"), password: "Passw0rd!x" });
  await expect(page).toHaveURL(/\/en\/app\/new-agency$/);
  await createAgency(page, { name: "Averyveryverylongagencynamewithoutanyspacesinitatall Media" });
  await expect(page.getByTestId("page-eyebrow")).toHaveText("Your agency");
  await page.setViewportSize({ width: 375, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});
