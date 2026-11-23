import { expect, test, type Page } from "@playwright/test";
import { applySubscriptionForTest, createAgency, grantPlatformAdmin, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

async function newUser(page: Page, prefix: string) {
  const email = uniqueEmail(prefix);
  await signUp(page, { name: "Billing Person", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  return email;
}

test("an admin sets list prices, the agency sees the plans, and a subscription shows its state", async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = await (await browser.newContext()).newPage();
  const admin = await (await browser.newContext()).newPage();

  await newUser(owner, "billowner");
  const agencyId = await createAgency(owner, { name: "Billing Agency" });
  const adminEmail = await newUser(admin, "billadmin");
  await grantPlatformAdmin(adminEmail);

  await admin.goto("/en/admin/plans");
  await admin.getByTestId("plan-starter-price-usd").fill("49");
  await admin.getByTestId("plan-starter-price-egp").fill("2400");
  await admin.getByTestId("plan-prices-save-starter").click();
  await expect(admin.getByText("Prices saved.")).toBeVisible();

  // The agency sees the priced plan, in dollars in English and pounds in Arabic.
  await owner.goto(`/en/app/${agencyId}/billing`);
  await expect(owner.getByTestId("offer-starter")).toBeVisible();
  await expect(owner.getByTestId("offer-price-starter")).toContainText("$49");
  await expect(owner.getByTestId("offer-trial")).toHaveCount(0);
  await expect(owner.getByTestId("subscription-card")).toHaveCount(0);
  await owner.goto(`/ar/app/${agencyId}/billing`);
  await expect(owner.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(owner.getByTestId("offer-price-starter")).toContainText(/ج\.م|EGP/);

  // An active subscription gives the plan and shows when it renews.
  applySubscriptionForTest({ agencyId, plan: "starter", status: "active", periodEndDays: 25 });
  await owner.goto(`/en/app/${agencyId}/billing`);
  await expect(owner.getByTestId("plan-name")).toHaveText("Starter");
  await expect(owner.getByTestId("subscription-card")).toHaveAttribute("data-status", "active");
  await expect(owner.getByTestId("offer-starter")).toHaveAttribute("data-current", "true");

  // A failed payment keeps the plan and warns until the grace period ends.
  applySubscriptionForTest({ agencyId, plan: "starter", status: "past_due", periodEndDays: 1, graceDays: 5 });
  await owner.goto(`/en/app/${agencyId}/billing`);
  await expect(owner.getByTestId("plan-name")).toHaveText("Starter");
  await expect(owner.getByTestId("subscription-past-due")).toBeVisible();

  // After the grace period the plan is gone and the agency is back on the trial rules.
  applySubscriptionForTest({ agencyId, plan: "starter", status: "past_due", periodEndDays: -10, graceDays: -1 });
  await owner.goto(`/en/app/${agencyId}/billing`);
  await expect(owner.getByTestId("plan-name")).toHaveText("Free trial");

  // The platform owner sees cost and estimated margin.
  await admin.goto("/en/admin/monitoring");
  await expect(admin.getByTestId("margin-report")).toBeVisible();
  await expect(admin.getByTestId("margin-cost")).toBeVisible();
  await expect(admin.getByTestId("margin-table")).toBeVisible();
});
