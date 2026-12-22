import { expect, test, type Page } from "@playwright/test";
import { createAgency, grantPlatformAdmin, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

async function newUser(page: Page, prefix: string) {
  const email = uniqueEmail(prefix);
  await signUp(page, { name: "Plan Person", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  return email;
}

test("an admin grants a plan to an agency, the agency's limits follow, and the monitoring page loads", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  const admin = await (await browser.newContext()).newPage();

  await newUser(owner, "grantee");
  const agencyId = await createAgency(owner, { name: "Granted Agency" });
  await owner.goto(`/en/app/${agencyId}/billing`);
  await expect(owner.getByTestId("plan-name")).toHaveText("Free trial");

  const adminEmail = await newUser(admin, "padmin");
  await grantPlatformAdmin(adminEmail);

  // Grant the starter plan.
  await admin.goto("/en/admin/agencies");
  await expect(admin.getByTestId(`agency-plan-${agencyId}`)).toContainText("trial");
  await admin.getByTestId(`grant-open-${agencyId}`).click();
  await admin.getByTestId("grant-plan").selectOption("starter");
  await admin.getByTestId("grant-reason").fill("Pilot partner for the e2e test");
  await admin.getByTestId("grant-submit").click();
  await expect(admin.getByTestId(`agency-plan-${agencyId}`)).toContainText("starter");

  await owner.goto(`/en/app/${agencyId}/billing`);
  await expect(owner.getByTestId("plan-name")).toHaveText("Starter");
  await expect(owner.getByTestId("meter-runs-numbers")).toHaveText("0 / 30");
  await expect(owner.getByTestId("meter-seats-numbers")).toHaveText("1 / 3");

  // Revoke it: the agency is back on the trial.
  await admin.locator(`[data-testid^="revoke-"]`).first().click();
  await expect(admin.getByTestId(`agency-plan-${agencyId}`)).toContainText("trial");
  await owner.goto(`/en/app/${agencyId}/billing`);
  await expect(owner.getByTestId("plan-name")).toHaveText("Free trial");

  // A grant needs a reason.
  await admin.getByTestId(`grant-open-${agencyId}`).click();
  await expect(admin.getByTestId("grant-submit")).toBeDisabled();
  await admin.keyboard.press("Escape");

  // Monitoring loads and switches period.
  await admin.goto("/en/admin/monitoring");
  await expect(admin.getByTestId("tile-runs")).toBeVisible();
  await expect(admin.getByTestId("tile-cost")).toBeVisible();
  await admin.getByTestId("period-7").click();
  await expect(admin).toHaveURL(/days=7/);
  await expect(admin.getByTestId("tile-runs")).toBeVisible();
});

test("an admin edits a plan's allowances, and a non-admin gets a 404 on the admin pages", async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await (await browser.newContext()).newPage();
  const plain = await (await browser.newContext()).newPage();

  const adminEmail = await newUser(admin, "plansadmin");
  await grantPlatformAdmin(adminEmail);
  await admin.goto("/en/admin/plans");
  const clients = admin.getByTestId("plan-agency-clients");
  await expect(clients).toHaveValue("25");
  await clients.fill("26");
  await admin.getByTestId("plan-save-agency").click();
  await expect(admin.getByText("Plan saved.")).toBeVisible();
  await admin.reload();
  await expect(admin.getByTestId("plan-agency-clients")).toHaveValue("26");
  // Put it back so other runs start from the seeded value.
  await admin.getByTestId("plan-agency-clients").fill("25");
  await admin.getByTestId("plan-save-agency").click();
  await expect(admin.getByText("Plan saved.")).toBeVisible();

  // Storage for files on posts.
  const storage = admin.getByTestId("plan-agency-storage");
  await expect(storage).toHaveValue("5");
  await storage.fill("6");
  await admin.getByTestId("plan-storage-save-agency").click();
  await expect(admin.getByText("Storage saved.")).toBeVisible();
  await admin.reload();
  await expect(admin.getByTestId("plan-agency-storage")).toHaveValue("6");
  await admin.getByTestId("plan-agency-storage").fill("5");
  await admin.getByTestId("plan-storage-save-agency").click();
  await expect(admin.getByText("Storage saved.")).toBeVisible();

  await newUser(plain, "plainuser");
  await createAgency(plain, { name: "Plain Plans Agency" });
  for (const path of ["plans", "agencies", "monitoring"]) {
    const res = await plain.goto(`/en/admin/${path}`);
    expect(res?.status()).toBe(404);
  }
});
