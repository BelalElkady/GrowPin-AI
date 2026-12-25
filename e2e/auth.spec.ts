import { expect, test } from "@playwright/test";
import { emailedLink, signIn, signOut, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";
const NEW_AGENCY = /\/en\/app\/new-agency$/;

test("sign-up, sign-out, sign-in", async ({ page }) => {
  const email = uniqueEmail("a");
  await signUp(page, { name: "Test User", email, password });
  await expect(page).toHaveURL(NEW_AGENCY);
  await signOut(page);
  await signIn(page, { email, password });
  await expect(page).toHaveURL(NEW_AGENCY);
});

test("wrong password shows the translated error", async ({ page }) => {
  const email = uniqueEmail("b");
  await signUp(page, { name: "Test User", email, password });
  await expect(page).toHaveURL(NEW_AGENCY);
  await signOut(page);
  await signIn(page, { email, password: "wrong-password" });
  await expect(page.getByTestId("auth-error")).toHaveText(
    "The email or password is incorrect.",
  );
});

test("signed-out /en/app redirects to sign-in with next", async ({ page }) => {
  await page.goto("/en/app");
  await expect(page).toHaveURL(/\/en\/sign-in\?next=%2Fen%2Fapp$/);
});

test("external next is ignored after sign-in", async ({ page }) => {
  const email = uniqueEmail("c");
  await signUp(page, { name: "Test User", email, password });
  await expect(page).toHaveURL(NEW_AGENCY);
  await signOut(page);
  await signIn(page, { email, password, next: "https://evil.com" });
  await expect(page).toHaveURL(/localhost:3000\/en\/app\/new-agency$/);
});

test("a forgotten password is reset from the emailed link, on another device", async ({ page, browser }) => {
  const email = uniqueEmail("reset");
  await signUp(page, { name: "Test User", email, password });
  await expect(page).toHaveURL(NEW_AGENCY);
  await signOut(page);
  await page.getByTestId("forgot-password").click();
  await expect(page).toHaveURL(/\/en\/forgot-password$/);
  await page.locator("#email").fill(email);
  await page.getByTestId("reset-request-submit").click();
  await expect(page.getByTestId("reset-sent")).toContainText(email);

  const link = await emailedLink(email);
  const other = await (await browser.newContext()).newPage();
  await other.goto(link);
  await expect(other).toHaveURL(/\/en\/reset-password$/);
  await other.locator("#password").fill("N3wPassw0rd!x");
  await other.getByTestId("reset-submit").click();
  await expect(other).toHaveURL(NEW_AGENCY);
  await signOut(other);

  // The old password is over, and the new one works.
  await signIn(page, { email, password });
  await expect(page.getByTestId("auth-error")).toBeVisible();
  await signIn(page, { email, password: "N3wPassw0rd!x" });
  await expect(page).toHaveURL(NEW_AGENCY);

  // A link works once; after that it leads to the form that sends a new one.
  await other.goto(link);
  await expect(other).toHaveURL(/\/en\/forgot-password\?error=link_expired/);
  await expect(other.getByTestId("reset-link-expired")).toBeVisible();
  await other.context().close();
});

test("the new password page without a reset link asks for the email", async ({ page }) => {
  await page.goto("/ar/reset-password");
  await expect(page).toHaveURL(/\/ar\/forgot-password\?error=link_expired/);
});

test("an unknown address shows the translated not-found page", async ({ page }) => {
  const res = await page.goto("/ar/no-such-page");
  expect(res?.status()).toBe(404);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("not-found")).toContainText("الصفحة غير موجودة");
});
