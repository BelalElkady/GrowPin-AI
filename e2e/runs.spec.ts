import { expect, test, type Page } from "@playwright/test";
import {
  acceptInvite,
  createAgency,
  createClient,
  grantPlatformAdmin,
  inviteMember,
  runLocalJob,
  signUp,
  uniqueEmail,
} from "./helpers";

const password = "Passw0rd!x";

async function owner(page: Page) {
  const email = uniqueEmail("runowner");
  await signUp(page, { name: "Run Owner", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Run Agency" });
  const clientUrl = await createClient(page, agencyId, "Sahel Dental");
  return { email, agencyId, clientUrl };
}

// Starts a run from the client page and returns its id (the run page URL ends with it).
async function startRun(page: Page, clientUrl: string, o: { type?: string; language?: "en" | "ar"; brief: string }) {
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type").click();
  await page.getByTestId(`run-type-option-${o.type ?? "lead_gen_90"}`).click();
  if (o.language === "ar") {
    await page.getByTestId("run-language").click();
    await page.getByTestId("run-language-option-ar").click();
  }
  await page.locator("#runBrief").fill(o.brief);
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

test("a strategist starts a lead_gen_90 run; the local worker completes it; steps, cost and QA pass are shown", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Grow new patient bookings in 90 days." });
  await expect(page.getByTestId("run-status")).toHaveText("Queued");
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  await expect(page.getByTestId("run-qa-verdict")).toHaveText("Pass");
  for (const key of ["plan", "spec:strategy", "spec:paid_media", "spec:crm_automation", "spec:commercial", "consolidate", "qa"])
    await expect(page.getByTestId(`step-${key}`)).toContainText("Completed");
  await expect(page.getByTestId("run-cost")).toContainText("$");
  await expect(page.getByTestId("run-result")).toContainText("FAKE-MODEL-OUTPUT narrative");
  await expect(page.getByTestId("run-cancel")).toHaveCount(0);
  // The client page lists the run.
  await page.goto(clientUrl);
  await expect(page.getByTestId(`run-link-${runId}`)).toBeVisible();
});

test("a finished run opens as a visual report in English and Arabic", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Report me." });
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await page.getByTestId("run-open-report").click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}\/report$/);
  await expect(page.getByTestId("report-tile")).toHaveCount(4);
  await expect(page.getByTestId("report-chart")).toHaveCount(3);
  await expect(page.getByTestId("report-roadmap-item")).toHaveCount(2);
  await expect(page.getByTestId("report-calendar-item")).toHaveCount(1);
  await expect(page.getByTestId("report-qa-verdict")).toContainText("Pass");
  // A target is never presented as client data, and a missing figure says what it needs.
  await expect(page.getByTestId("report-tiles").locator('[data-origin="target"]')).toHaveText("Target");
  await expect(page.getByTestId("report-tiles")).toContainText("Needs: Ad account export");
  await expect(page.getByTestId("report-gaps")).toContainText("ad account export");
  await expect(page.getByTestId("report-narrative")).toContainText("FAKE-MODEL-OUTPUT narrative");
  await expect(page.getByTestId("report-specialists").locator("details")).not.toHaveCount(0);

  await page.goto(page.url().replace("/en/", "/ar/"));
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("report-tiles").locator('[data-origin="target"]')).toHaveText("هدف");
  await expect(page.getByTestId("report-chart")).toHaveCount(3);
});

test("a report that does not exist, or has no result yet, says so", async ({ page }) => {
  const { agencyId, clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Not done." });
  await page.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  await expect(page.getByTestId("report-not-ready")).toBeVisible();
  await page.goto(`/en/app/${agencyId}/runs/00000000-0000-4000-8000-000000000000/report`);
  await expect(page.getByTestId("report-not-found")).toBeVisible();
});

test("a run with clarification questions waits, the strategist answers, and the worker completes it", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { type: "go_to_market", brief: "Launch in Riyadh. ASK-QUESTION" });
  expect(runLocalJob("run", runId)).toBe("waiting");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Waiting for input");
  await expect(page.getByTestId("run-questions")).toContainText("FAKE-QUESTION");
  await page.locator("#answer-0").fill("About 5,000 USD a month.");
  await page.getByTestId("answer-submit").click();
  await expect(page.getByTestId("run-status")).toHaveText("Running");
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  await expect(page.getByTestId("run-answers")).toContainText("About 5,000 USD a month.");
});

test("a viewer sees the run read-only with no start, answer or cancel controls", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();
  const { agencyId, clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Read-only check. ASK-QUESTION" });
  expect(runLocalJob("run", runId)).toBe("waiting");

  const email = uniqueEmail("viewer");
  const link = await inviteMember(page, { agencyId, email, role: "viewer" });
  await signUp(viewer, { name: "View Only", email, password });
  await viewer.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(viewer, link);
  await page.goto(clientUrl);
  await page.getByTestId("assign-open").click();
  await page.getByRole("checkbox", { name: /View Only/ }).click();
  await page.getByTestId("assign-submit").click();
  await expect(page.getByTestId("assign-dialog")).toBeHidden();

  await viewer.goto(clientUrl);
  await expect(viewer.getByTestId(`run-link-${runId}`)).toBeVisible();
  await expect(viewer.getByTestId("run-open")).toHaveCount(0);
  await viewer.getByTestId(`run-link-${runId}`).click();
  await expect(viewer.getByTestId("run-status")).toHaveText("Waiting for input");
  await expect(viewer.getByTestId("run-questions")).toContainText("FAKE-QUESTION");
  await expect(viewer.getByTestId("answer-submit")).toHaveCount(0);
  await expect(viewer.getByTestId("run-cancel")).toHaveCount(0);
});

test("a strategist cancels a queued run and the worker leaves it cancelled", async ({ page }) => {
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Cancel me." });
  await page.getByTestId("run-cancel").click();
  await expect(page.getByTestId("run-status")).toHaveText("Cancelled");
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Cancelled");
  await expect(page.locator('[data-testid^="step-"]')).toHaveCount(0);
});

test("Arabic run page renders rtl", async ({ page }) => {
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { language: "ar", brief: "خطة تسويق" });
  await page.goto(page.url().replace("/en/", "/ar/"));
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("run-status")).toHaveText("في قائمة الانتظار");
  expect(runId).toMatch(/[0-9a-f-]{36}/);
});

test("an admin changes core agents for paid_ads", async ({ page }) => {
  const email = uniqueEmail("admin");
  await signUp(page, { name: "Admin Person", email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  await grantPlatformAdmin(email);
  await page.goto("/en/admin");
  await page.getByTestId("admin-nav-deliverables").click();
  await expect(page.getByTestId("deliverable-row-paid_ads")).toBeVisible();
  const cro = page.getByTestId("core-paid_ads-cro");
  const wasOn = (await cro.getAttribute("data-state")) === "checked";
  await cro.click();
  await page.getByTestId("deliverable-save-paid_ads").click();
  await expect(page.getByText("Deliverable type saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByTestId("core-paid_ads-cro")).toHaveAttribute("data-state", wasOn ? "unchecked" : "checked");
  // Put it back.
  await page.getByTestId("core-paid_ads-cro").click();
  await page.getByTestId("deliverable-save-paid_ads").click();
  await expect(page.getByText("Deliverable type saved.")).toBeVisible();
});
