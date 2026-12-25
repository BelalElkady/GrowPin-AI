import { expect, test, type Page } from "@playwright/test";
import {
  acceptInvite,
  answerInputsForTest,
  failRunAtQaForTest,
  failStepForTest,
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
  answerInputsForTest(clientUrl.split("/").pop()!);
  return { email, agencyId, clientUrl };
}

// Starts a run from the client page and returns its id (the run page URL ends with it).
async function startRun(page: Page, clientUrl: string, o: { type?: string; language?: "en" | "ar"; brief: string }) {
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId(`run-type-option-${o.type ?? "lead_gen_90"}`).click();
  if (o.language === "ar") {
    await page.getByTestId("run-language").click();
    await page.getByTestId("run-language-option-ar").click();
  }
  if (o.type === "go_to_market") await page.getByTestId("profile-field-business_model").selectOption("b2b");
  await page.locator("#runBrief").fill(o.brief);
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

test("a strategist starts a lead_gen_90 run; the local worker completes it; steps, cost and QA pass are shown", async ({ page }) => {
  test.setTimeout(120_000);
  const { agencyId, clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Grow new patient bookings in 90 days." });
  await expect(page.getByTestId("run-status")).toHaveText("Queued");
  // A "running now" card follows the workflow from any page: it shows this run while it is active...
  await page.goto(`/en/app/${agencyId}`);
  const live = page.getByTestId("live-runs");
  await expect(live).toBeVisible();
  await expect(live.getByTestId("live-run")).toHaveCount(1);
  await expect(live).toContainText("Sahel Dental");
  await expect(live.getByTestId("live-run")).toHaveAttribute("data-status", "queued");
  await live.getByTestId("live-run").click();
  await expect(page).toHaveURL(new RegExp(`/runs/${runId}$`));
  // On the run's own page the card is not repeated; back on another page it is there again.
  await expect(live).toHaveCount(0);
  await page.goto(`/en/app/${agencyId}`);
  await expect(live).toBeVisible();
  expect(runLocalJob("run", runId)).toBe("done");
  // ...and drops it by itself once the run has finished, without a reload.
  await expect(live).toHaveCount(0, { timeout: 20_000 });
  await page.goto(`/en/app/${agencyId}/runs/${runId}`);
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  await expect(page.getByTestId("run-qa-verdict")).toHaveText("Pass");
  for (const key of ["plan", "brief:marketing", "brief:sales", "spec:strategy", "spec:paid_media", "spec:crm_automation", "spec:commercial", "combine:marketing", "combine:sales", "consolidate", "qa"])
    await expect(page.getByTestId(`step-${key}`)).toContainText("Completed");
  await expect(page.getByTestId("run-cost")).toContainText("$");
  // The finished text lives in the report; the run page does not repeat it.
  await expect(page.getByTestId("run-result")).toHaveCount(0);
  await expect(page.getByTestId("run-open-report")).toBeVisible();

  // The workflow shows only this deliverable's agents (the fake managers also planned seo and others).
  for (const key of ["plan", "brief:marketing", "brief:sales", "spec:strategy", "spec:paid_media", "spec:crm_automation", "spec:commercial", "combine:marketing", "combine:sales", "consolidate", "qa"])
    await expect(page.getByTestId(`flow-node-${key}`)).toHaveAttribute("data-status", "completed");
  await expect(page.getByTestId("flow-node-spec:seo")).toHaveCount(0);
  await expect(page.getByTestId("step-spec:seo")).toHaveCount(0);
  // Clicking a box shows what that step did.
  await page.getByTestId("flow-node-spec:paid_media").click();
  await expect(page.getByTestId("flow-details")).toHaveAttribute("data-step", "spec:paid_media");
  await expect(page.getByTestId("flow-details-status")).toContainText("Completed");
  await expect(page.getByTestId("flow-details-narrative")).toContainText("FAKE-MODEL-OUTPUT narrative");
  await page.getByTestId("flow-node-qa").click();
  await expect(page.getByTestId("flow-details")).toHaveAttribute("data-step", "qa");
  // In Arabic the diagram starts on the reading side: the plan box sits to the right of the QA box.
  await page.goto(page.url().replace("/en/", "/ar/"));
  const planBox = (await page.getByTestId("flow-node-plan").boundingBox())!;
  const qaBox = (await page.getByTestId("flow-node-qa").boundingBox())!;
  expect(planBox.x).toBeGreaterThan(qaBox.x);
  await page.goto(page.url().replace("/ar/", "/en/"));
  await expect(page.getByTestId("run-cancel")).toHaveCount(0);
  // The client page does not repeat the runs; the Runs page lists it.
  await page.goto(clientUrl);
  await expect(page.getByTestId("client-runs")).toHaveCount(0);
  await expect(page.getByTestId(`run-link-${runId}`)).toHaveCount(0);
  await page.getByTestId("nav-runs").click();
  await expect(page.getByTestId(`run-row-${runId}`)).toBeVisible();
});

test("a finished run opens as a visual report in English and Arabic", async ({ page }) => {
  test.setTimeout(120_000);
  const { agencyId, clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Report me." });
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await page.getByTestId("run-open-report").click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}\/report$/);
  await expect(page.getByTestId("report-tile")).toHaveCount(6);
  await expect(page.getByTestId("report-chart")).toHaveCount(4);
  await expect(page.getByTestId("report-roadmap-item")).toHaveCount(3);
  // Who does what, for how much: every figure says where it comes from, and code adds up the costs.
  await expect(page.getByTestId("report-activity")).toHaveCount(10);
  const ads = page.getByTestId("report-activity").filter({ hasText: "Launch search ads" });
  await expect(ads).toContainText("Weeks 3 to 12");
  await expect(ads.locator("[data-origin]")).toHaveText(["Assumption", "Target"]);
  await expect(page.getByTestId("report-activity").last()).toContainText("Unknown, needs data");
  await expect(page.getByTestId("report-activities-total")).toContainText("Activity costs: 2,550");
  await expect(page.getByTestId("report-activities-total")).toContainText("1 cost needs data");
  await expect(page.getByTestId("report-calendar-item")).toHaveCount(1);
  await expect(page.getByTestId("report-qa-verdict")).toContainText("Pass");
  // A target is never presented as client data, and a missing figure says what it needs.
  await expect(page.getByTestId("report-tiles").locator('[data-origin="target"]')).toHaveText(["Target", "Target"]);
  await expect(page.getByTestId("report-tiles")).toContainText("Needs: Ad account export");
  await expect(page.getByTestId("report-gaps")).toContainText("ad account export");
  await expect(page.getByTestId("report-narrative")).toContainText("FAKE-MODEL-OUTPUT narrative");
  await expect(page.getByTestId("report-specialists").locator("details")).not.toHaveCount(0);

  // The deliverables list shows it and opens it.
  await page.goto(`/en/app/${agencyId}/deliverables`);
  await expect(page.getByTestId(`deliverable-row-${runId}`)).toContainText("Sahel Dental");
  await page.getByTestId(`deliverable-open-${runId}`).click();
  await expect(page).toHaveURL(new RegExp(`/runs/${runId}/report$`));

  const reportUrl = page.url();
  // The home page shows the finished report and the month's usage.
  await page.goto(`/en/app/${agencyId}`);
  await expect(page.getByTestId("count-ready")).toHaveText("1");
  await expect(page.getByTestId("count-runs")).toHaveText("1 / 3");
  await expect(page.getByTestId("home-latest")).toContainText("Sahel Dental");

  await page.goto(reportUrl.replace("/en/", "/ar/"));
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("report-tiles").locator('[data-origin="target"]')).toHaveText(["هدف", "هدف"]);
  await expect(page.getByTestId("report-activities")).toContainText("النتيجة المتوقعة");
  await expect(page.getByTestId("report-chart")).toHaveCount(4);
});

test("a strategist edits a report: the number is tagged edited, a new version is saved and version 1 stays readable", async ({ page }) => {
  test.setTimeout(120_000);
  const { agencyId, clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Edit me." });
  expect(runLocalJob("run", runId)).toBe("done");
  const report = `/en/app/${agencyId}/runs/${runId}/report`;
  await page.goto(report);
  await expect(page.getByTestId("report-version")).toHaveAttribute("data-version", "1");
  await expect(page.getByTestId("report-edited-note")).toHaveCount(0);

  await page.getByTestId("report-edit").click();
  await expect(page.getByText("Value", { exact: true }).first()).toBeVisible();
  await page.getByTestId("edit-metric-value-0").fill("200");
  await page.getByTestId("edit-narrative").fill("Rewritten by the agency.");
  await page.getByTestId("edit-roadmap-item-0").fill("Fix tracking first");
  await page.getByTestId("edit-activity-cost-1").fill("1200");
  await page.getByTestId("edit-save").click();

  await expect(page).toHaveURL(new RegExp(`/runs/${runId}/report$`));
  await expect(page.getByTestId("report-version")).toHaveAttribute("data-version", "2");
  await expect(page.getByTestId("report-edited-note")).toBeVisible();
  await expect(page.getByTestId("report-narrative")).toContainText("Rewritten by the agency.");
  await expect(page.getByTestId("report-tiles").locator('[data-origin="edited"]')).toHaveCount(1);
  await expect(page.getByTestId("report-tiles")).toContainText("200");
  await expect(page.getByTestId("report-roadmap")).toContainText("Fix tracking first");
  await expect(page.getByTestId("report-activities").locator('[data-origin="edited"]')).toHaveCount(1);
  await expect(page.getByTestId("report-activities-total")).toContainText("2,850");

  // Version 1 is untouched.
  await page.getByTestId("report-version-link-1").click();
  await expect(page.getByTestId("report-version")).toHaveAttribute("data-version", "1");
  await expect(page.getByTestId("report-old-note")).toBeVisible();
  await expect(page.getByTestId("report-tiles").locator('[data-origin="edited"]')).toHaveCount(0);
  await expect(page.getByTestId("report-narrative")).toContainText("FAKE-MODEL-OUTPUT narrative");
});

test("saving from an out-of-date editor is refused instead of overwriting", async ({ browser }) => {
  test.setTimeout(120_000);
  const first = await (await browser.newContext()).newPage();
  const { agencyId, clientUrl } = await owner(first);
  const runId = await startRun(first, clientUrl, { brief: "Conflict." });
  expect(runLocalJob("run", runId)).toBe("done");
  const edit = `/en/app/${agencyId}/runs/${runId}/report/edit`;
  await first.goto(edit);
  // A second editor session for the same user, opened before the first one saves.
  const state = await first.context().storageState();
  const second = await (await browser.newContext({ storageState: state })).newPage();
  await second.goto(edit);
  // A new page's pointer rests at (0, 0), on the sidebar rail. Scrolling to the save button then
  // counts as hovering the rail, which opens the sidebar over the button. Rest it on the content.
  await second.mouse.move(900, 300);

  await first.getByTestId("edit-narrative").fill("First save.");
  await first.getByTestId("edit-save").click();
  await expect(first).toHaveURL(new RegExp(`/runs/${runId}/report$`));

  await second.getByTestId("edit-narrative").fill("Second save.");
  await second.getByTestId("edit-save").click();
  await expect(second.getByTestId("edit-error")).toContainText("changed by someone else");
  await first.reload();
  await expect(first.getByTestId("report-narrative")).toContainText("First save.");
});

test("a report that does not exist, or has no result yet, says so", async ({ page }) => {
  const { agencyId, clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Not done." });
  await page.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  await expect(page.getByTestId("report-not-ready")).toBeVisible();
  await page.goto(`/en/app/${agencyId}/runs/00000000-0000-4000-8000-000000000000/report`);
  await expect(page.getByTestId("report-not-found")).toBeVisible();
});

test("a failed run is retried from where it stopped: finished steps stay, only QA runs again", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Retry me." });
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  const strategyBefore = await page.getByTestId("step-spec:strategy").innerText();

  failRunAtQaForTest(runId);
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Failed");
  await expect(page.getByTestId("step-qa")).toContainText("Incomplete");
  await page.getByTestId("run-retry").click();
  await expect(page.getByTestId("run-status")).toHaveText("Queued");
  await expect(page.getByTestId("run-retry")).toHaveCount(0);
  await expect(page.getByTestId("step-qa")).toContainText("Queued");

  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  await expect(page.getByTestId("run-qa-verdict")).toHaveText("Pass");
  await expect(page.getByTestId("step-qa")).toContainText("Completed");
  // The specialist's step was not run (or billed) again.
  expect(await page.getByTestId("step-spec:strategy").innerText()).toBe(strategyBefore);
});

test("a finished run is re-run from a chosen box: that step and what follows run again, earlier steps are kept", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Re-run me." });
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  const strategyBefore = await page.getByTestId("step-spec:strategy").innerText();

  await page.getByTestId("flow-node-spec:paid_media").click();
  await page.getByTestId("flow-rerun-open").click();
  await expect(page.getByTestId("flow-rerun-warning")).toContainText("Earlier steps keep their results");
  await page.getByTestId("flow-rerun-confirm").click();

  await expect(page.getByTestId("run-status")).toHaveText("Queued");
  await expect(page.getByTestId("flow-node-spec:paid_media")).toHaveAttribute("data-status", "queued");
  // Its manager's report and the final one follow. So does the Sales Manager's, whose own work uses the
  // consultant's prices; the sales specialist's work is kept.
  for (const key of ["combine:marketing", "spec:commercial", "combine:sales"]) await expect(page.getByTestId(`flow-node-${key}`)).toHaveAttribute("data-status", "queued");
  await expect(page.getByTestId("flow-node-spec:crm_automation")).toHaveAttribute("data-status", "completed");
  await expect(page.getByTestId("flow-node-consolidate")).toHaveAttribute("data-status", "queued");
  await expect(page.getByTestId("flow-node-qa")).toHaveAttribute("data-status", "queued");
  await expect(page.getByTestId("flow-node-spec:strategy")).toHaveAttribute("data-status", "completed");
  await expect(page.getByTestId("flow-node-plan")).toHaveAttribute("data-status", "completed");

  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  await expect(page.getByTestId("flow-node-qa")).toHaveAttribute("data-status", "completed");
  expect(await page.getByTestId("step-spec:strategy").innerText()).toBe(strategyBefore);
  // Nothing to re-run from while the run is going, and not for a box that never started.
  await page.getByTestId("flow-node-plan").click();
  await expect(page.getByTestId("flow-rerun-open")).toBeVisible();
});

test("the hierarchy is shown by name: who directs, briefs, reports and signs off, in both languages", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Show me the team." });
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  const node = (key: string) => page.getByTestId(`flow-node-${key}`);
  await expect(node("plan")).toContainText("Commercial Director");
  await expect(node("brief:sales")).toContainText("Sales Manager");
  await expect(node("combine:marketing")).toContainText("Marketing Manager");
  await expect(node("combine:marketing")).toContainText("department report");
  await expect(node("consolidate")).toContainText("Commercial Director");
  await expect(page.getByTestId("run-plan-agents")).toContainText("Sales Manager");
  // The report opens with the departments' parts, then the specialists' work.
  await page.getByTestId("run-open-report").click();
  const parts = page.getByTestId("report-specialists").locator("summary");
  await expect(parts).toHaveText(["Marketing Manager", "Sales Manager", "Strategy", "Paid Media", "CRM & Automation", "Commercial Consultant"]);
  await page.goto(page.url().replace("/en/", "/ar/"));
  await expect(parts.first()).toHaveText("مدير التسويق");
  await page.goto(page.url().replace("/report", ""));
  await expect(node("consolidate")).toContainText("المدير التجاري");
});

test("one department has no sign-off, and re-running its manager's brief starts the work after it again", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { type: "paid_ads", brief: "Launch." });
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  await expect(page.getByTestId("flow-node-consolidate")).toContainText("Marketing Manager");
  await expect(page.locator('[data-testid^="flow-node-combine"]')).toHaveCount(0);

  await page.getByTestId("flow-node-brief:marketing").click();
  await page.getByTestId("flow-rerun-open").click();
  await expect(page.getByTestId("flow-rerun-warning")).toContainText("briefs the team again");
  await page.getByTestId("flow-rerun-confirm").click();
  await expect(page.getByTestId("run-status")).toHaveText("Queued");
  await expect(page.getByTestId("flow-node-plan")).toHaveAttribute("data-status", "completed");
  await expect(page.getByTestId("flow-node-spec:paid_media")).toHaveCount(0);
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
});

test("a re-run is only offered when every earlier step completed", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Order matters." });
  expect(runLocalJob("run", runId)).toBe("done");
  failStepForTest(runId, "spec:strategy");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Failed");

  // Consolidation and QA come after the failed specialist: no re-run from them yet.
  await page.getByTestId("flow-node-consolidate").click();
  await expect(page.getByTestId("flow-rerun-blocked")).toContainText("Strategy");
  await expect(page.getByTestId("flow-rerun-open")).toHaveCount(0);
  await page.getByTestId("flow-node-qa").click();
  await expect(page.getByTestId("flow-rerun-open")).toHaveCount(0);
  // The failed specialist itself, and the plan before it, can be chosen.
  await page.getByTestId("flow-node-spec:strategy").click();
  await expect(page.getByTestId("flow-rerun-open")).toBeVisible();
  await page.getByTestId("flow-node-plan").click();
  await expect(page.getByTestId("flow-rerun-open")).toBeVisible();
  // Re-running the failed specialist makes the later steps available again once it completes.
  await page.getByTestId("flow-node-spec:strategy").click();
  await page.getByTestId("flow-rerun-open").click();
  await page.getByTestId("flow-rerun-confirm").click();
  await expect(page.getByTestId("run-status")).toHaveText("Queued");
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  await page.getByTestId("flow-node-qa").click();
  await expect(page.getByTestId("flow-rerun-open")).toBeVisible();
});

test("a cancelled run is started again from the first box", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { brief: "Cancel then re-run." });
  await page.getByTestId("run-cancel").click();
  await expect(page.getByTestId("run-status")).toHaveText("Cancelled");
  await page.getByTestId("flow-node-plan").click();
  await page.getByTestId("flow-rerun-open").click();
  await page.getByTestId("flow-rerun-confirm").click();
  await expect(page.getByTestId("run-status")).toHaveText("Queued");
  expect(runLocalJob("run", runId)).toBe("done");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Completed");
  await expect(page.getByTestId("flow-node-qa")).toHaveAttribute("data-status", "completed");
});

test("a run with clarification questions waits, the strategist answers, and the worker completes it", async ({ page }) => {
  test.setTimeout(120_000);
  const { clientUrl } = await owner(page);
  const runId = await startRun(page, clientUrl, { type: "go_to_market", brief: "Launch in Riyadh. ASK-QUESTION" });
  expect(runLocalJob("run", runId)).toBe("waiting");
  await page.reload();
  await expect(page.getByTestId("run-status")).toHaveText("Waiting for input");
  await expect(page.getByTestId("run-questions")).toContainText("FAKE-QUESTION");
  // The questions come after the workflow, so the run's progress is the first thing on the page.
  const flowBox = (await page.getByTestId("run-flow-section").boundingBox())!;
  const questionsBox = (await page.getByTestId("run-questions").boundingBox())!;
  expect(questionsBox.y).toBeGreaterThan(flowBox.y + flowBox.height - 1);
  // A link under the status takes the person straight to them.
  await expect(page.getByTestId("run-jump-questions")).toBeVisible();
  await page.getByTestId("run-jump-questions").click();
  await expect(page.locator("#answer-0")).toBeInViewport();
  // The form says how far along it is, will not send an empty answer, and offers a way out for a
  // question the person cannot answer.
  await expect(page.getByTestId("answer-progress")).toContainText("0 of 1 answered");
  await expect(page.getByTestId("answer-submit")).toBeDisabled();
  await page.getByTestId("answer-unknown-0").click();
  await expect(page.locator("#answer-0")).toHaveValue(/don't know/i);
  await expect(page.getByTestId("answer-progress")).toContainText("1 of 1 answered");
  await expect(page.getByTestId("answer-submit")).toBeEnabled();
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
  await expect(viewer.getByTestId("run-open")).toHaveCount(0);
  await viewer.getByTestId("nav-runs").click();
  await viewer.getByTestId(`run-open-${runId}`).click();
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
