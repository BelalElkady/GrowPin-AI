import { expect, test, type Page } from "@playwright/test";
import { acceptInvite, createAgency, createClient, inviteMember, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

async function startCustomRun(page: Page, clientUrl: string, brief: string): Promise<string> {
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-custom").click();
  await page.locator("#runBrief").fill(brief);
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

test("the Runs page lists runs, filters by status and shows nothing to a user without access", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();

  await signUp(owner, { name: "List Owner", email: uniqueEmail("listowner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "List Agency" });
  const clientUrl = await createClient(owner, agencyId, "List Client");

  const keep = await startCustomRun(owner, clientUrl, "Keep me queued.");
  // Once the client has a run, its setup step for a first deliverable is done.
  await owner.goto(clientUrl);
  await expect(owner.getByTestId("client-setup-run")).toHaveAttribute("data-done", "true");
  const gone = await startCustomRun(owner, clientUrl, "Cancel me.");
  await owner.getByTestId("run-cancel").click();
  await expect(owner.getByTestId("run-status")).toHaveText("Cancelled");

  await owner.getByTestId("nav-runs").click();
  await expect(owner.getByTestId("runs-table")).toBeVisible();
  await expect(owner.getByTestId(`run-row-${keep}`)).toBeVisible();
  await expect(owner.getByTestId(`run-row-${gone}`)).toBeVisible();

  // The summary chips count the runs, and a run that has not started yet says it is in line.
  await expect(owner.getByTestId("runs-chip-all")).toContainText("2");
  await expect(owner.getByTestId("runs-count-completed")).toHaveText("0");
  await expect(owner.getByTestId(`run-progress-${keep}`)).toContainText("Waiting in line");
  await expect(owner.getByTestId(`run-progress-${gone}`)).toHaveText("");
  // A chip is also a filter.
  await owner.getByTestId("runs-chip-completed").click();
  await expect(owner).toHaveURL(/status=completed/);
  await expect(owner.getByTestId("runs-empty")).toBeVisible();
  await owner.getByTestId("runs-chip-all").click();
  await expect(owner.getByTestId(`run-row-${keep}`)).toBeVisible();

  await owner.getByTestId("filter-status").selectOption("cancelled");
  await owner.getByTestId("filter-apply").click();
  await expect(owner).toHaveURL(/status=cancelled/);
  await expect(owner.getByTestId(`run-row-${gone}`)).toBeVisible();
  await expect(owner.getByTestId(`run-row-${keep}`)).toHaveCount(0);

  // A bad filter in the URL is ignored, not an error.
  await owner.goto(`/en/app/${agencyId}/runs?status=exploded&page=abc&client=nope`);
  await expect(owner.getByTestId(`run-row-${keep}`)).toBeVisible();

  // A viewer who is not assigned to the client sees no runs.
  const email = uniqueEmail("listviewer");
  const link = await inviteMember(owner, { agencyId, email, role: "viewer" });
  await signUp(viewer, { name: "List Viewer", email, password });
  await viewer.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(viewer, link);
  await viewer.goto(`/en/app/${agencyId}/runs`);
  await expect(viewer.getByTestId("runs-empty")).toBeVisible();
  await expect(viewer.getByTestId("runs-table")).toHaveCount(0);

  // Open a run from the list.
  await owner.goto(`/en/app/${agencyId}/runs`);
  await owner.getByTestId(`run-open-${keep}`).click();
  await expect(owner).toHaveURL(new RegExp(`/runs/${keep}$`));
});

test("the Arabic Runs page renders right to left", async ({ page }) => {
  await signUp(page, { name: "Ar Owner", email: uniqueEmail("arlist"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Ar List Agency" });
  await page.goto(`/ar/app/${agencyId}/runs`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("runs-empty")).toBeVisible();
});
