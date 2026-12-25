import { expect, test, type Page } from "@playwright/test";
import { createAgency, signUp, uniqueEmail } from "./helpers";

const colour = (page: Page) => page.getByTestId("growpin-mark").first().evaluate((el) => getComputedStyle(el).color);
const sidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("the logo is on the public pages, in English and Arabic", async ({ page }) => {
  for (const locale of ["en", "ar"])
    for (const path of ["", "/privacy", "/sign-in", "/sign-up"]) {
      await page.goto(`/${locale}${path}`);
      await expect(page.getByRole("img", { name: "GrowPin", exact: true }).first()).toBeVisible();
    }
  await page.goto("/en/sign-in");
  await page.getByTestId("growpin-logo").first().click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByTestId("landing-footer").getByTestId("growpin-logo")).toBeVisible();
});

test("the symbol is yellow on dark and black on light", async ({ page }) => {
  await page.goto("/en");
  await expect(page.locator("html.dark")).toHaveCount(1);
  expect(await colour(page)).toBe("rgb(245, 239, 66)");
  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html.light")).toHaveCount(1);
  expect(await colour(page)).toBe("rgb(17, 17, 17)");
});

test("the tab and home-screen icons are linked and served", async ({ page }) => {
  await page.goto("/en");
  for (const rel of ["icon", "apple-touch-icon"]) {
    const href = await page.locator(`link[rel="${rel}"]`).first().getAttribute("href");
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toMatch(/^image\//);
  }
});

test("graphics are decoration: hidden from screen readers, not clickable, no sideways scroll", async ({ page }) => {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of ["/en", "/ar", "/en/sign-in", "/ar/sign-in"]) {
      await page.goto(path);
      const graphics = page.getByTestId("growpin-graphic");
      await expect(graphics).toHaveCount(path.endsWith("sign-in") ? 1 : 3);
      for (const g of await graphics.all()) {
        await expect(g).toHaveAttribute("aria-hidden", "true");
        await expect(g).toHaveCSS("pointer-events", "none");
      }
      expect(await sidewaysScroll(page), `${path} at ${width}px`).toBe(0);
    }
  }
  // The arrow sits at the end of the reading line: right in English, left in Arabic.
  const centre = async (path: string) => {
    await page.goto(path);
    const box = (await page.getByTestId("growpin-graphic").first().boundingBox())!;
    return box.x + box.width / 2;
  };
  expect(await centre("/en")).toBeGreaterThan(640);
  expect(await centre("/ar")).toBeLessThan(640);
});

test("the collapsed sidebar shows the whole symbol, and the phone's top bar the logo", async ({ page }) => {
  await signUp(page, { name: "Logo User", email: uniqueEmail("logo"), password: "Passw0rd!x" });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const id = await createAgency(page, { name: "Logo Agency" });
  for (const locale of ["en", "ar"]) {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/${locale}/app/${id}`);
    await page.mouse.move(640, 400);
    const strip = (await page.getByTestId("sidebar").boundingBox())!;
    expect(strip.width).toBeLessThan(60);
    const mark = (await page.getByTestId("sidebar").getByTestId("growpin-mark").boundingBox())!;
    expect(mark.x).toBeGreaterThanOrEqual(strip.x);
    expect(mark.x + mark.width).toBeLessThanOrEqual(strip.x + strip.width);
    await page.setViewportSize({ width: 375, height: 800 });
    await expect(page.getByRole("banner").getByTestId("growpin-logo")).toBeVisible();
  }
});
