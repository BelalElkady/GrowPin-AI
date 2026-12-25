import { expect, test, type Page } from "@playwright/test";
import { createAgency, createClient, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

async function ownerWithClient(page: Page) {
  await signUp(page, { name: "Plan Owner", email: uniqueEmail("planowner"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Plan Agency" });
  const clientUrl = await createClient(page, agencyId, "Plan Client");
  return { agencyId, clientUrl };
}

async function openStartDialog(page: Page, clientUrl: string) {
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-custom").click();
  await page.locator("#runBrief").fill("A short brief.");
}

test("a trial agency sees its plan and usage, and the fourth run shows the trial message", async ({ page }) => {
  test.setTimeout(120_000);
  const { agencyId, clientUrl } = await ownerWithClient(page);

  await page.goto(`/en/app/${agencyId}/billing`);
  await expect(page.getByTestId("plan-name")).toHaveText("Free trial");
  await expect(page.getByTestId("plan-note")).toContainText("Free trial until");
  await expect(page.getByTestId("meter-runs-numbers")).toHaveText("0 / 3");
  await expect(page.getByTestId("meter-clients-numbers")).toHaveText("1 / 5");
  await expect(page.getByTestId("meter-seats-numbers")).toHaveText("1 / 5");
  await expect(page.getByTestId("plan-contact-link")).toHaveAttribute("href", /^mailto:.+@.+\?subject=.*Plan%20Agency$/);

  for (let i = 0; i < 3; i++) {
    await openStartDialog(page, clientUrl);
    await page.getByTestId("run-start-submit").click();
    await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  }
  await openStartDialog(page, clientUrl);
  await page.getByTestId("run-start-submit").click();
  await expect(page.getByTestId("run-start-error")).toContainText("no runs left");

  await page.goto(`/en/app/${agencyId}/billing`);
  await expect(page.getByTestId("meter-runs-numbers")).toHaveText("3 / 3");
});

test("the Arabic plan page renders right to left", async ({ page }) => {
  const { agencyId } = await ownerWithClient(page);
  await page.goto(`/ar/app/${agencyId}/billing`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("plan-name")).toHaveText("تجربة مجانية");
});
