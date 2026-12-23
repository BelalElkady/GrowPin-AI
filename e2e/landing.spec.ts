import { expect, test } from "@playwright/test";
import { createAgency, signUp, uniqueEmail } from "./helpers";

test("the public home page shows the product and leads to sign-up, in English and Arabic", async ({ page }) => {
  await page.goto("/en");
  await expect(page.getByTestId("landing-title")).toContainText("reports you can stand behind");
  for (const id of ["landing-preview", "landing-facts", "landing-how", "landing-hubs", "landing-team", "landing-evidence", "landing-markets", "landing-cta", "landing-footer"])
    await expect(page.getByTestId(id)).toBeVisible();
  // The sample report shows the origin of each figure, as a client reads it.
  await expect(page.getByTestId("landing-preview")).toContainText("From your data");
  await expect(page.getByTestId("landing-preview")).toContainText("Needs data");
  // The whole job as one short line of five stops, ending in the report.
  await expect(page.getByTestId("landing-workflow-step")).toHaveCount(5);
  await expect(page.getByTestId("landing-workflow")).toContainText("Independent review");
  // Six hubs, each with two outcomes and a way into the free trial.
  await expect(page.getByTestId("landing-hub")).toHaveCount(6);
  await expect(page.getByTestId("landing-hubs")).toContainText("Paid Media Hub");
  await expect(page.getByTestId("landing-hub").first().locator("li")).toHaveCount(2);
  await page.getByTestId("landing-hub-link").first().click();
  await expect(page).toHaveURL(/\/en\/sign-up$/);
  await page.goto("/en");
  await page.getByTestId("hero-start").click();
  await expect(page).toHaveURL(/\/en\/sign-up$/);

  await page.goto("/ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("landing-title")).toContainText("تقارير");
  await expect(page.getByTestId("landing-preview")).toContainText("من بياناتك");
  await expect(page.getByTestId("landing-hub")).toHaveCount(6);
  await expect(page.getByTestId("landing-hubs")).toContainText("مركز");
});

test("tags on the light cards stay readable when the app theme is dark", async ({ page }) => {
  await page.goto("/en");
  await expect(page.locator("html.dark")).toHaveCount(1);
  const target = page.getByTestId("landing-evidence").locator('[data-origin="target"]');
  const [r] = (await target.evaluate((el) => getComputedStyle(el).color)).match(/\d+/g)!.map(Number);
  // Dark amber on a pale chip: the red channel is well below the light amber of the dark theme.
  expect(r).toBeLessThan(200);
});

test("a signed-in visitor gets a button into the workspace", async ({ page }) => {
  await signUp(page, { name: "Landing User", email: uniqueEmail("landing"), password: "Passw0rd!x" });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  await createAgency(page, { name: "Landing Agency" });
  await page.goto("/en");
  await expect(page.getByTestId("landing-open-app")).toBeVisible();
  await expect(page.getByTestId("landing-start")).toHaveCount(0);
});

test("the privacy policy is public, in English and Arabic, and linked from where people sign in", async ({ page }) => {
  await page.goto("/en");
  await page.getByTestId("footer-privacy").click();
  await expect(page).toHaveURL(/\/en\/privacy$/);
  await expect(page).toHaveTitle(/Privacy policy/);
  await expect(page.getByTestId("privacy-section")).toHaveCount(11);
  await expect(page.locator("#accounts")).toContainText("We never publish, edit or delete anything on these accounts.");
  await expect(page.locator("#delete").getByRole("link")).toHaveAttribute("href", /^mailto:.+@growpin\.co$/);

  await page.goto("/ar/sign-up");
  await page.getByTestId("auth-privacy").click();
  await expect(page).toHaveURL(/\/ar\/privacy$/);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("#accounts")).toContainText("إنستغرام");
});
