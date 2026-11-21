import { expect, test, type Page } from "@playwright/test";
import { createAgency, createClient, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";
const SITE = "http://127.0.0.1:3999";
// The e2e app server shortens the read cooldown to 3 s (playwright.config.ts).
const COOLDOWN_MS = 3_500;

async function read(page: Page, url: string) {
  await page.getByTestId("website-url").fill(url);
  await page.getByTestId("website-read").click();
}

test("website reading: pages, citation, failures, cooldown and Arabic", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();

  await signUp(owner, {
    name: "Sara Owner",
    email: uniqueEmail("owner"),
    password,
  });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(
    owner,
    agencyId,
    "Nile Foods",
    `${SITE}/`,
  );

  // The address is prefilled from the client; reading it lists the three pages as plain text
  await expect(owner.getByTestId("website-url")).toHaveValue(`${SITE}/`);
  await owner.getByTestId("website-read").click();
  const pages = owner.getByTestId("website-pages").locator("li");
  await expect(pages).toHaveCount(3);
  await expect(owner.getByTestId("website-pages")).toContainText(
    `${SITE}/pricing`,
  );
  await expect(owner.getByTestId("website-pages").locator("a")).toHaveCount(0);
  await expect(owner.getByTestId("website-error")).toHaveCount(0);

  // A second read inside the cooldown is refused with a readable message and fetches nothing
  await read(owner, `${SITE}/down`);
  await expect(owner.getByTestId("website-error")).toContainText(
    "wait a moment",
  );
  await expect(pages).toHaveCount(3);

  // The facts can cite the read: the saved label says so, with the host only
  await owner.getByTestId("profile-field-company").fill("Meal delivery");
  await owner.getByTestId("profile-source-company").selectOption("from_website");
  await expect(owner.getByTestId("profile-ref-company")).toContainText(
    "From website · 127.0.0.1",
  );
  await owner.getByTestId("profile-save-company").click();
  await expect(owner.getByTestId("profile-saved-company")).toBeVisible();
  await expect(owner.getByTestId("profile-label-company")).toContainText(
    "From website",
  );

  // A site that errors is recorded as a failed read with the translated reason only
  await owner.waitForTimeout(COOLDOWN_MS);
  await read(owner, `${SITE}/down`);
  await expect(owner.getByTestId("website-error")).toContainText(
    "could not reach",
  );
  await expect(owner.getByTestId("website-error")).not.toContainText("500");
  await expect(owner.getByTestId("website-pages")).toHaveCount(0);

  // An address outside the allow list is blocked, without naming anything internal
  await owner.waitForTimeout(COOLDOWN_MS);
  await read(owner, "http://localhost:3000/");
  await expect(owner.getByTestId("website-error")).toContainText(
    "cannot be read",
  );
  await expect(owner.getByTestId("website-error")).not.toContainText(
    "localhost",
  );

  // Saving the fact again keeps its snapshot reference
  await owner.reload();
  await expect(owner.getByTestId("profile-ref-company")).toContainText(
    "From website · 127.0.0.1",
  );
  await owner.getByTestId("profile-field-company").fill("Meal delivery co");
  await owner.getByTestId("profile-save-company").click();
  await expect(owner.getByTestId("profile-saved-company")).toBeVisible();
  await owner.reload();
  await expect(owner.getByTestId("profile-label-company")).toContainText(
    "From website · 127.0.0.1",
  );
  await expect(owner.getByTestId("profile-field-company")).toHaveValue(
    "Meal delivery co",
  );

  // Arabic: rtl page with Arabic labels, and the failure reason is translated
  await owner.goto(clientUrl.replace("/en/", "/ar/"));
  await expect(owner.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(owner.getByTestId("website-panel")).toContainText(
    /[؀-ۿ]/,
  );
  await expect(owner.getByTestId("website-error")).toContainText(
    /[؀-ۿ]/,
  );
  await expect(owner.getByTestId("website-read")).toContainText(
    /[؀-ۿ]/,
  );
});
