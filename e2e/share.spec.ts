import { expect, test, type Page } from "@playwright/test";
import { createAgency, createClient, runLocalJob, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

async function setup(page: Page) {
  await signUp(page, { name: "Share Owner", email: uniqueEmail("shareowner"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Share Agency" });
  const clientUrl = await createClient(page, agencyId, "Sahel Dental");
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type").click();
  await page.getByTestId("run-type-option-lead_gen_90").click();
  await page.locator("#runBrief").fill("Share me.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runId = page.url().split("/").pop()!;
  expect(runLocalJob("run", runId)).toBe("done");
  return { agencyId, runId };
}

async function saveBrandKit(page: Page, agencyId: string) {
  await page.goto(`/en/app/${agencyId}/brand-kit`);
  await page.locator("#displayName").fill("Nile Studio");
  await page.locator("#contactLine").fill("hello@nile.test");
  await page.getByTestId("brand-save").click();
  await expect(page.getByTestId("brand-saved")).toBeVisible();
}

test("sharing needs a brand kit; a shared page shows the client view and can be revoked", async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = await (await browser.newContext()).newPage();
  const { agencyId, runId } = await setup(owner);
  const share = `/en/app/${agencyId}/runs/${runId}/report/share`;

  await owner.goto(share);
  await expect(owner.getByTestId("share-needs-brand")).toBeVisible();
  await saveBrandKit(owner, agencyId);

  // Edit a number first, so version 2 has an edited figure the client must not see marked.
  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report/edit`);
  await owner.getByTestId("edit-metric-value-0").fill("200");
  await owner.getByTestId("edit-save").click();
  await expect(owner.getByTestId("report-edited-note")).toBeVisible();

  await owner.goto(share);
  await expect(owner.getByTestId("share-version")).toHaveValue("2");
  await owner.getByTestId("share-expires").fill(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  await owner.getByTestId("share-create").click();
  const url = await owner.getByTestId("share-new-url").inputValue();
  expect(url).toMatch(/\/en\/r\/[0-9a-f]{64}$/);

  // Anyone with the link, signed out, sees the client view.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  const page = visitor.getByTestId("shared-report");
  await expect(page).toBeVisible();
  await expect(visitor.getByTestId("brand-header")).toContainText("Nile Studio");
  await expect(visitor.getByTestId("brand-footer")).toContainText("hello@nile.test");
  await expect(page).toContainText("Sahel Dental");
  await expect(page).toContainText("Target");
  await expect(page).toContainText("Needs data");
  await expect(page).toContainText("Estimate");
  await expect(page).toContainText("From your data");
  await expect(page).toContainText("200");
  await expect(visitor.getByTestId("shared-narrative")).toBeVisible();
  await expect(visitor.getByTestId("shared-limitations")).toBeVisible();
  await expect(visitor.getByTestId("shared-appendices")).toHaveCount(0);
  // Nothing internal, and no GrowPin branding.
  const text = (await page.innerText()).toLowerCase();
  for (const hidden of ["edited by agency", "qa findings", "qa:", "verdict", "quality check", "growpin"]) expect(text).not.toContain(hidden);
  expect(await visitor.title()).not.toContain("GrowPin");
  // A light page whatever the app theme is.
  const bg = await page.evaluate((el) => getComputedStyle(el).backgroundColor, await page.elementHandle());
  const [r, g, b] = bg.match(/\d+/g)!.map(Number);
  expect(r + g + b).toBeGreaterThan(600);
  expect(await visitor.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
  expect(await visitor.locator('meta[name="referrer"]').getAttribute("content")).toBe("no-referrer");
  // The agency's own pages are not reachable from the link.
  await visitor.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  await expect(visitor).not.toHaveURL(/\/report$/);

  // The agency sees the open, then revokes.
  await owner.goto(share);
  await expect(owner.getByTestId("share-link-opened")).toContainText("Opened");
  await owner.getByTestId("share-link-row").first().getByRole("button").click();
  await expect(owner.getByTestId("share-link-row").first()).toHaveAttribute("data-status", "revoked");
  await visitor.goto(url);
  await expect(visitor.getByTestId("shared-unavailable")).toBeVisible();
  await visitor.goto(`/en/r/${"0".repeat(64)}`);
  await expect(visitor.getByTestId("shared-unavailable")).toBeVisible();
  await visitor.goto("/en/r/not-a-token");
  await expect(visitor.getByTestId("shared-unavailable")).toBeVisible();
});

test("the original version with appendices, and an Arabic shared page", async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = await (await browser.newContext()).newPage();
  const { agencyId, runId } = await setup(owner);
  await saveBrandKit(owner, agencyId);
  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report/share`);
  await owner.getByTestId("share-appendices").check();
  await owner.getByTestId("share-create").click();
  const url = await owner.getByTestId("share-new-url").inputValue();
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  await expect(visitor.getByTestId("shared-appendices")).toBeVisible();
  await visitor.goto(url.replace("/en/r/", "/ar/r/"));
  await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(visitor.getByTestId("shared-report")).toContainText("Nile Studio");
});
