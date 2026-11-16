import type { Page } from "@playwright/test";

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export async function signUp(
  page: Page,
  o: { name: string; email: string; password: string; locale?: string },
) {
  await page.goto(`/${o.locale ?? "en"}/sign-up`);
  await page.locator("#fullName").fill(o.name);
  await page.locator("#email").fill(o.email);
  await page.locator("#password").fill(o.password);
  await page.getByTestId("auth-submit").click();
}

export async function signIn(
  page: Page,
  o: { email: string; password: string; locale?: string; next?: string },
) {
  const q = o.next ? `?next=${encodeURIComponent(o.next)}` : "";
  await page.goto(`/${o.locale ?? "en"}/sign-in${q}`);
  await page.locator("#email").fill(o.email);
  await page.locator("#password").fill(o.password);
  await page.getByTestId("auth-submit").click();
}

export async function createAgency(
  page: Page,
  o: { name: string; country?: string; locale?: string },
): Promise<string> {
  await page.goto(`/${o.locale ?? "en"}/app/new-agency`);
  await page.locator("#agencyName").fill(o.name);
  if (o.country) {
    await page.getByTestId("country-select").click();
    await page.getByRole("option", { name: o.country }).click();
  }
  await page.getByTestId("create-agency-submit").click();
  await page.waitForURL(/\/app\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

export async function signOut(page: Page) {
  await page.getByTestId("user-menu").click();
  await page.getByTestId("sign-out").click();
  await page.waitForURL(/\/sign-in/);
}
