import { expect, test } from "@playwright/test";
import { createAgency, createClient, runLocalJob, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

test("the bell shows a run's result with a link to it, and clears when read", async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, { name: "Bell Owner", email: uniqueEmail("bell"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Bell Agency" });
  const clientUrl = await createClient(page, agencyId, "Bell Client");

  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type").click();
  await page.getByTestId("run-type-option-custom").click();
  await page.locator("#runBrief").fill("Bell test.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runId = page.url().split("/").pop()!;

  // Nothing to report while the run only exists.
  await expect(page.getByTestId("bell")).toBeVisible();
  await expect(page.getByTestId("bell-count")).toHaveCount(0);

  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("bell-count")).toHaveText("1");

  await page.getByTestId("bell").click();
  const item = page.getByTestId("bell-menu").locator('[data-testid^="bell-item-"]');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Custom deliverable for Bell Client is ready.");
  await page.getByTestId("bell-mark-all").click();
  await expect(page.getByTestId("bell-count")).toHaveCount(0);

  // The item stays in the list (now read) and opens its run.
  await expect(item).toHaveCount(1);
  await item.click();
  await expect(page).toHaveURL(new RegExp(`/runs/${runId}$`));
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
});

test("the Arabic bell opens right to left with its empty message", async ({ page }) => {
  await signUp(page, { name: "Bell Ar", email: uniqueEmail("bellar"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Bell Ar Agency" });
  await page.goto(`/ar/app/${agencyId}`);
  await page.getByTestId("bell").click();
  await expect(page.getByTestId("bell-empty")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
});
