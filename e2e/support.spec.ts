import { expect, test } from "@playwright/test";
import { createAgency, createClient, grantPlatformAdmin, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

test("an owner lets support look at one client; support reads only that client, every view is logged, and revoking ends it", async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = await (await browser.newContext()).newPage();
  const support = await (await browser.newContext()).newPage();

  await signUp(owner, { name: "Support Owner", email: uniqueEmail("supowner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Support Agency" });
  const clientUrl = await createClient(owner, agencyId, "Visible Client");
  const otherUrl = await createClient(owner, agencyId, "Hidden Client");

  const supportEmail = uniqueEmail("supstaff");
  await signUp(support, { name: "GrowPin Support", email: supportEmail, password });
  await support.waitForURL(/\/en\/app\/new-agency$/);
  await grantPlatformAdmin(supportEmail);

  // Before any grant: support has no way in.
  await support.goto(clientUrl);
  await expect(support.getByTestId("no-access")).toBeVisible();
  await support.goto("/en/admin/support");
  await expect(support.getByTestId("support-none")).toBeVisible();

  // The owner grants access for 24 hours.
  await owner.goto(clientUrl);
  await expect(owner.getByTestId("support-panel")).toBeVisible();
  await owner.getByTestId("support-hours").selectOption("24");
  await owner.getByTestId("support-grant").click();
  await expect(owner.getByTestId("support-grant-row")).toHaveAttribute("data-status", "active");
  await expect(owner.getByTestId("support-views")).toContainText("Not opened yet");

  // Support finds it in the admin list and opens the client, read only.
  await support.goto("/en/admin/support");
  await expect(support.getByTestId("support-open-row")).toContainText("Visible Client");
  await support.getByTestId("support-open-link").click();
  await expect(support.getByTestId("support-banner")).toContainText("Visible Client");
  await expect(support.getByTestId("client-name")).toHaveText("Visible Client");
  await expect(support.getByTestId("run-open")).toHaveCount(0);
  await expect(support.getByTestId("assign-open")).toHaveCount(0);
  await expect(support.getByTestId("support-panel")).toHaveCount(0);
  // The agency's other client stays closed.
  await support.goto(otherUrl);
  await expect(support.getByTestId("client-not-found")).toBeVisible();

  // The owner sees the views in the audit trail.
  await owner.reload();
  await expect(owner.getByTestId("support-views")).toContainText(/Opened \d+ times?/);

  // Revoking ends access at once.
  await owner.getByTestId("support-grant-row").getByRole("button").click();
  await expect(owner.getByTestId("support-grant-row")).toHaveAttribute("data-status", "revoked");
  await support.goto(clientUrl);
  await expect(support.getByTestId("no-access")).toBeVisible();
  await support.goto("/en/admin/support");
  await expect(support.getByTestId("support-none")).toBeVisible();
});

test("the support panel shows for the owner, in English and Arabic", async ({ page }) => {
  await signUp(page, { name: "Panel Owner", email: uniqueEmail("panelowner"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Panel Agency" });
  const url = await createClient(page, agencyId, "Panel Client");
  await page.goto(url);
  await expect(page.getByTestId("support-panel")).toBeVisible();
  await page.goto(url.replace("/en/", "/ar/"));
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("support-panel")).toBeVisible();
});
