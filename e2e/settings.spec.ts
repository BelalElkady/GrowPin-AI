import { expect, test } from "@playwright/test";
import {
  acceptInvite,
  createAgency,
  inviteMember,
  signIn,
  signOut,
  signUp,
  uniqueEmail,
} from "./helpers";

const password = "Passw0rd!x";

test("owner renames the agency and the sidebar shows it after reload", async ({
  page,
}) => {
  await signUp(page, {
    name: "Sara Owner",
    email: uniqueEmail("set"),
    password,
  });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Old Name Co" });
  await page.goto(`/en/app/${agencyId}/settings`);
  await page.locator("#settingsAgencyName").fill("New Name Co");
  await page.getByTestId("agency-save").click();
  await expect(page.getByTestId("agency-saved")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("agency-switcher")).toContainText(
    "New Name Co",
  );

  await page.locator("#settingsFullName").fill("Sara Renamed");
  await page.getByTestId("profile-save").click();
  await expect(page.getByTestId("profile-saved")).toBeVisible();
  await page.reload();
  await expect(page.locator("#settingsFullName")).toHaveValue("Sara Renamed");
});

test("a strategist sees the agency fields disabled", async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const memberCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  const member = await memberCtx.newPage();
  await signUp(owner, {
    name: "Owner",
    email: uniqueEmail("own"),
    password,
  });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Locked Agency" });
  const memberEmail = uniqueEmail("str");
  const link = await inviteMember(owner, {
    agencyId,
    email: memberEmail,
    role: "strategist",
  });
  await signUp(member, { name: "Strat", email: memberEmail, password });
  await member.waitForURL(/\/app\/new-agency$/);
  await acceptInvite(member, link);
  await member.goto(`/en/app/${agencyId}/settings`);
  await expect(member.locator("#settingsAgencyName")).toBeDisabled();
  await expect(member.getByTestId("country-select")).toBeDisabled();
  await expect(member.getByTestId("agency-save")).toHaveCount(0);
  await expect(member.locator("#settingsFullName")).toBeEnabled();
  await ownerCtx.close();
  await memberCtx.close();
});

test("language choice persists across sign-in", async ({ page }) => {
  const email = uniqueEmail("lang");
  await signUp(page, { name: "Lang User", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Lang Agency" });
  await page.goto(`/en/app/${agencyId}/settings`);
  await page.getByTestId("pref-language").click();
  await page.getByTestId("pref-language-ar").click();
  await expect(page).toHaveURL(new RegExp(`/ar/app/${agencyId}/settings$`));
  await expect(page.locator("html[dir=rtl]")).toHaveCount(1);
  await signOut(page);
  await signIn(page, { email, password, locale: "en" });
  await page.waitForURL(/\/ar\/app\//);
  await expect(page.locator("html[dir=rtl]")).toHaveCount(1);
});

test("theme choice follows the user into a new browser context", async ({
  browser,
}) => {
  const ctx1 = await browser.newContext();
  const page = await ctx1.newPage();
  const email = uniqueEmail("theme");
  await signUp(page, { name: "Theme User", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Theme Agency" });
  await page.goto(`/en/app/${agencyId}/settings`);
  await page.getByTestId("pref-theme").click();
  await page.getByTestId("pref-theme-light").click();
  await expect(page.locator("html.light")).toHaveCount(1);
  await expect(page.getByTestId("prefs-saved")).toBeVisible();
  await ctx1.close();

  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  await signIn(page2, { email, password });
  await page2.waitForURL(/\/en\/app\/[0-9a-f-]{36}/);
  await expect(page2.locator("html.light")).toHaveCount(1);
  await ctx2.close();
});

test("the user-menu toggle persists the theme when signed in", async ({
  browser,
}) => {
  const ctx1 = await browser.newContext();
  const page = await ctx1.newPage();
  const email = uniqueEmail("tog");
  await signUp(page, { name: "Tog User", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  await createAgency(page, { name: "Tog Agency" });
  await page.getByTestId("user-menu").click();
  await page.getByTestId("theme-toggle").click();
  await expect(page.locator("html.light")).toHaveCount(1);
  await page.waitForTimeout(1000);
  await ctx1.close();

  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  await signIn(page2, { email, password });
  await page2.waitForURL(/\/en\/app\/[0-9a-f-]{36}/);
  await expect(page2.locator("html.light")).toHaveCount(1);
  await ctx2.close();
});
