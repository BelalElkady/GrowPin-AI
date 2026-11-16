import { expect, test } from "@playwright/test";

test("/ar is rtl with lang=ar, /en is ltr", async ({ page }) => {
  await page.goto("/ar");
  await expect(page.locator("html[dir=rtl][lang=ar]")).toHaveCount(1);
  await page.goto("/en");
  await expect(page.locator("html[dir=ltr][lang=en]")).toHaveCount(1);
});

test("/ redirects to /en", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/en$/);
});

test("dark by default; light survives reload", async ({ page }) => {
  await page.goto("/en");
  await expect(page.locator("html.dark")).toHaveCount(1);
  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html.light")).toHaveCount(1);
  await page.reload();
  await expect(page.locator("html.light")).toHaveCount(1);
});

test("locale switch keeps the path", async ({ page }) => {
  await page.goto("/en");
  await page.getByTestId("locale-switch").click();
  await expect(page).toHaveURL(/\/ar$/);
  await expect(page.locator("html[dir=rtl]")).toHaveCount(1);
});

test("bare path gets the locale prefix", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page).toHaveURL(/\/en\/sign-in$/);
});
