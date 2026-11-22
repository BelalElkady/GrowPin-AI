import { expect, test, type Page } from "@playwright/test";
import { createAgency, grantPlatformAdmin, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

async function newUser(page: Page, prefix: string) {
  const email = uniqueEmail(prefix);
  await signUp(page, { name: "Test Person", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  return email;
}

test("a non-admin agency owner gets a 404 at /en/admin and sees no admin menu item", async ({ page }) => {
  await newUser(page, "plain");
  const agencyId = await createAgency(page, { name: "Plain Agency" });
  const res = await page.goto("/en/admin");
  expect(res?.status()).toBe(404);
  await page.goto(`/en/app/${agencyId}`);
  await page.getByTestId("user-menu").click();
  await expect(page.getByTestId("sign-out")).toBeVisible();
  await expect(page.getByTestId("admin-link")).toHaveCount(0);
});

test("an admin edits an agent's max tokens and the list shows the new value", async ({ page }) => {
  const email = await newUser(page, "admin");
  await grantPlatformAdmin(email);
  await page.goto("/en/admin");
  await expect(page.getByTestId("agents-table")).toBeVisible();
  await expect(page.getByTestId("agent-max-tokens-strategy")).toHaveText("8000");
  await page.getByTestId("agent-row-strategy").getByRole("link").click();
  await page.locator("#agentMaxTokens").fill("9000");
  await page.getByTestId("agent-settings-save").click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  await page.goto("/en/admin");
  await expect(page.getByTestId("agent-max-tokens-strategy")).toHaveText("9000");
  // Put it back so other runs start from the seeded value.
  await page.goto("/en/admin/agents/strategy");
  await page.locator("#agentMaxTokens").fill("8000");
  await page.getByTestId("agent-settings-save").click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
});

test("an admin saves and activates a new prompt version, then rolls back to version 1", async ({ page }) => {
  const email = await newUser(page, "admin");
  await grantPlatformAdmin(email);
  await page.goto("/en/admin/agents/cro");
  const rows = page.locator('li[data-testid^="version-"]');
  const before = await rows.count();
  await expect(page.getByTestId("version-1")).toBeVisible();
  await page.getByTestId("prompt-body").fill("Edited CRO prompt body for the e2e test.");
  await page.locator("#promptNote").fill("e2e edit");
  await page.getByTestId("prompt-save-activate").click();
  await expect(page.getByTestId(`version-active-${before + 1}`)).toBeVisible();
  await expect(rows).toHaveCount(before + 1);
  await page.getByTestId("version-activate-1").click();
  await expect(page.getByTestId("version-active-1")).toBeVisible();
  // The editor follows the rollback: it no longer shows the edited text.
  await expect(page.getByTestId("prompt-body")).not.toHaveValue("Edited CRO prompt body for the e2e test.");
  await expect(rows).toHaveCount(before + 1);
});

test("the admin panel renders in Arabic with dir=rtl and translated headings", async ({ page }) => {
  const email = await newUser(page, "admin");
  await grantPlatformAdmin(email);
  await page.goto("/ar/admin");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "الوكلاء" })).toBeVisible();
  await page.goto("/ar/admin/agents/strategy");
  await expect(page.getByTestId("agent-title")).toHaveText("الاستراتيجية");
});

test("an admin runs a test for the strategy agent and sees FAKE-MODEL-OUTPUT, tokens and cost", async ({ page }) => {
  const email = await newUser(page, "admin");
  await grantPlatformAdmin(email);
  await page.goto("/en/admin/agents/strategy");
  await page.getByTestId("test-run").click();
  await expect(page.getByTestId("test-outcome")).toContainText("Succeeded");
  await expect(page.getByTestId("test-text")).toContainText("FAKE-MODEL-OUTPUT");
  await expect(page.getByTestId("test-tokens")).toHaveText("100 / 50");
  await expect(page.getByTestId("test-cost")).toHaveText("0.0001");
});

test("the test panel works in Arabic", async ({ page }) => {
  const email = await newUser(page, "admin");
  await grantPlatformAdmin(email);
  await page.goto("/ar/admin/agents/qa_reviewer");
  await page.getByTestId("test-run").click();
  await expect(page.getByTestId("test-outcome")).toContainText("نجح");
  await expect(page.getByTestId("test-text")).toContainText("FAKE-MODEL-OUTPUT");
});
