import { expect, test } from "@playwright/test";
import { createAgency, grantPlatformAdmin, heartbeatForTest, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

test("pages carry the security headers and the content policy blocks nothing the app needs", async ({ page }) => {
  test.setTimeout(120_000);
  const blocked: string[] = [];
  page.on("console", (m) => {
    if (/content security policy|refused to (load|connect|apply|execute)/i.test(m.text())) blocked.push(m.text());
  });

  const res = await page.goto("/en/sign-in");
  const h = res!.headers();
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["x-frame-options"]).toBe("DENY");
  expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");

  await signUp(page, { name: "Sec Owner", email: uniqueEmail("sec"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Sec Agency" });
  // A logo from the storage host must still load under img-src.
  await page.goto(`/en/app/${agencyId}/brand-kit`);
  await page.locator("#displayName").fill("Sec Studio");
  await page.getByTestId("logo-input-light").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await page.getByTestId("brand-save").click();
  await expect(page.getByTestId("brand-saved")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("brand-header").locator("img")).toBeVisible();
  for (const path of ["", "/projects", "/runs", "/billing", "/team", "/settings"]) {
    await page.goto(`/en/app/${agencyId}${path}`);
    await expect(page.locator("main")).toBeVisible();
  }
  await page.goto(`/ar/app/${agencyId}/brand-kit`);
  await expect(page.getByTestId("brand-form")).toBeVisible();
  expect(blocked).toEqual([]);
});

test("the health check answers without a session", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ status: "ok" });
  expect(res.headers()["cache-control"]).toContain("no-store");
});

test("the admin sees whether the worker is alive", async ({ page }) => {
  const email = uniqueEmail("wadmin");
  await signUp(page, { name: "Worker Admin", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  await grantPlatformAdmin(email);
  heartbeatForTest();
  await page.goto("/en/admin/monitoring");
  await expect(page.getByTestId("worker-status")).toHaveAttribute("data-health", "ok");
  await expect(page.getByTestId("worker-health")).toContainText("Running");
  await expect(page.getByTestId("worker-stuck")).toHaveCount(0);
});
