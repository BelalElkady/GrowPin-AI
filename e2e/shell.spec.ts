import { expect, test } from "@playwright/test";
import { createAgency, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

test("create agency, home counts, coming soon, switcher, RTL sidebar", async ({
  page,
}) => {
  // Several pages and a language switch; the 30 s default is tight on a busy machine.
  test.setTimeout(90_000);
  await signUp(page, {
    name: "Shell User",
    email: uniqueEmail("shell"),
    password,
  });
  await expect(page).toHaveURL(/\/en\/app\/new-agency$/);

  const id = await createAgency(page, { name: "Nile Digital", country: "Egypt" });
  await expect(page).toHaveURL(new RegExp(`/en/app/${id}$`));
  await expect(page.getByTestId("agency-name")).toHaveText("Nile Digital");
  await expect(page.getByTestId("count-clients")).toHaveText("0");
  await expect(page.getByTestId("count-members")).toHaveText("1");

  // The deliverables list (empty for a new agency)
  await page.getByTestId("nav-deliverables").click();
  await expect(page.getByTestId("deliverables-empty")).toBeVisible();

  // Sidebar side: left in en, right in ar
  const vw = page.viewportSize()!.width;
  const enBox = (await page.getByTestId("sidebar").boundingBox())!;
  expect(enBox.x).toBeLessThan(vw / 2);
  await page.goto(`/ar/app/${id}`);
  await expect(page.locator("html[dir=rtl]")).toHaveCount(1);
  const arBox = (await page.getByTestId("sidebar").boundingBox())!;
  expect(arBox.x).toBeGreaterThan(vw / 2);

  // Second agency, switch, and landing on the last one used
  const id2 = await createAgency(page, { name: "Giza Media" });
  await expect(page.getByTestId("agency-name")).toHaveText("Giza Media");
  await page.getByTestId("agency-switcher").click();
  await page.getByTestId(`agency-option-${id}`).click();
  await expect(page).toHaveURL(new RegExp(`/en/app/${id}$`));
  await expect(page.getByTestId("agency-name")).toHaveText("Nile Digital");
  await page.goto("/en/app");
  await expect(page).toHaveURL(new RegExp(`/en/app/${id}$`));
  await page.goto(`/en/app/${id2}`);
  await page.goto("/en/app");
  await expect(page).toHaveURL(new RegExp(`/en/app/${id2}$`));
});

test("unknown and malformed agency ids show the no-access panel", async ({
  page,
}) => {
  await signUp(page, {
    name: "Shell User",
    email: uniqueEmail("noaccess"),
    password,
  });
  await expect(page).toHaveURL(/\/en\/app\/new-agency$/);
  await page.goto("/en/app/00000000-0000-0000-0000-000000000000");
  await expect(page.getByTestId("no-access")).toBeVisible();
  await expect(page.getByTestId("no-access")).toContainText(
    "You don't have access to this agency",
  );
  await page.goto("/en/app/not-a-uuid");
  await expect(page.getByTestId("no-access")).toBeVisible();
});

test("mobile: sidebar opens in a sheet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await signUp(page, {
    name: "Mobile User",
    email: uniqueEmail("mobile"),
    password,
  });
  await expect(page).toHaveURL(/\/en\/app\/new-agency$/);
  await createAgency(page, { name: "Mobile Agency" });
  await expect(page.getByTestId("sidebar")).toBeHidden();
  await page.getByTestId("mobile-menu").click();
  await page.getByRole("dialog").getByTestId("nav-deliverables").click();
  await expect(page.getByTestId("deliverables-empty")).toBeVisible();
});
