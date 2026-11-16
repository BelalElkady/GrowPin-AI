import { expect, test } from "@playwright/test";
import { signIn, signOut, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

// TODO(Task 7): tighten to /en/app/new-agency once that route exists.
test("sign-up, sign-out, sign-in", async ({ page }) => {
  const email = uniqueEmail("a");
  await signUp(page, { name: "Test User", email, password });
  await expect(page).toHaveURL(/\/en\/app/);
  await signOut(page);
  await signIn(page, { email, password });
  await expect(page).toHaveURL(/\/en\/app/);
});

test("wrong password shows the translated error", async ({ page }) => {
  const email = uniqueEmail("b");
  await signUp(page, { name: "Test User", email, password });
  await expect(page).toHaveURL(/\/en\/app/);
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
  await expect(page).toHaveURL(/\/en\/app/);
  await signOut(page);
  await signIn(page, { email, password, next: "https://evil.com" });
  await expect(page).toHaveURL(/localhost:3000\/en\/app/);
});
