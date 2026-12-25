import { createHmac } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import en from "../messages/en.json" with { type: "json" };
import {
  acceptInvite,
  answerInputsForTest,
  createAgency,
  createClient,
  inviteMember,
  runLocalJob,
  signUp,
  uniqueEmail,
} from "./helpers";

const password = "Passw0rd!x";

async function saveBrandKit(page: Page, agencyId: string) {
  await page.goto(`/en/app/${agencyId}/brand-kit`);
  await page.locator("#displayName").fill("Nile Studio");
  await page.locator("#contactLine").fill("hello@nile.test");
  await page.getByTestId("brand-save").click();
  await expect(page.getByTestId("brand-saved")).toBeVisible();
}

// A share link for the run's latest version; returns its address.
async function shareLink(page: Page, agencyId: string, runId: string): Promise<string> {
  await page.goto(`/en/app/${agencyId}/runs/${runId}/report/share`);
  await page.getByTestId("share-create").click();
  return page.getByTestId("share-new-url").inputValue();
}

// Ticks "show to the client" and waits until it is saved: the box is disabled while it saves. Waiting for a
// response instead would also match the page's own poll for running workflows, sent to the same address.
async function showChecks(page: Page): Promise<void> {
  const visible = page.getByTestId("account-check-visible");
  await visible.check();
  await expect(visible).toBeChecked();
  await expect(visible).toBeEnabled();
  await expect(page.getByTestId("account-check-visible-error")).toHaveCount(0);
}

async function startCalendar(page: Page, clientUrl: string): Promise<string> {
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-content_calendar").click();
  await page.getByTestId("cal-channel-instagram").click();
  await page.getByTestId("cal-length-2w").click();
  await page.getByTestId("cal-perweek-2").click();
  await page.getByTestId("cal-language-en").click();
  await page.locator("#runBrief").fill("Plan the next two weeks.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runId = page.url().split("/").pop()!;
  expect(runLocalJob("run", runId)).toBe("done");
  return runId;
}

// Signs in with Facebook in the tab it opens and picks one of the two Pages. The page it was asked from stays open.
async function connectPage(page: Page, index: number, link = "account-connect"): Promise<void> {
  const [tab] = await Promise.all([page.context().waitForEvent("page"), page.getByTestId(link).click()]);
  await tab.waitForURL(/\/accounts\/choose\?choice=[0-9a-f-]{36}/);
  const options = tab.getByTestId("account-page-option");
  await expect(options).toHaveCount(2);
  await expect(options.nth(1)).toContainText("@niledental");
  await options.nth(index).click();
  await tab.getByTestId("account-page-choose").click();
  await expect(tab.getByTestId("account-done")).toHaveAttribute("data-result", "ok");
  await tab.close();
}

// Meta's sign-in is played by the fake server on :3998 (e2e/fixtures/meta-server.mjs).
test("connected accounts: one sign-in connects a Page and its Instagram, disconnect, read-only viewers, Arabic", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();

  await signUp(owner, { name: "Sara Owner", email: uniqueEmail("owner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(owner, agencyId, "Nile Dental");
  const profileUrl = `${clientUrl}?tab=profile`;
  await owner.goto(profileUrl);
  const section = owner.getByTestId("client-accounts");
  await expect(section).toBeVisible();
  await expect(section.getByTestId("account-item")).toHaveCount(0);

  // One Facebook sign-in. It finds two Pages, so the owner picks one; the first has no Instagram account.
  const instagram = owner.locator('[data-testid="account-item"][data-platform="instagram"]');
  const facebook = owner.locator('[data-testid="account-item"][data-platform="facebook"]');
  await connectPage(owner, 0);
  await expect(facebook).toContainText("Nile Dental Cairo");
  await expect(instagram).toHaveCount(0);
  await expect(owner.getByTestId("accounts-no-instagram")).toBeVisible();
  // The second one brings the Instagram account linked to it.
  await connectPage(owner, 1);
  await expect(facebook).toHaveAttribute("data-status", "connected");
  await expect(facebook).toContainText("Nile Dental Giza");
  await expect(facebook).not.toContainText("Nile Dental Cairo");
  await expect(instagram).toHaveAttribute("data-status", "connected");
  await expect(instagram).toContainText("niledental");
  await expect(owner.getByTestId("account-connect")).toHaveCount(0);
  await expect(owner.getByTestId("account-error")).toHaveCount(0);

  // Disconnecting asks first, then removes the account.
  await instagram.getByTestId("account-disconnect").click();
  await owner.getByTestId("account-disconnect-confirm").click();
  await expect(instagram).toHaveCount(0);
  await expect(facebook).toBeVisible();
  await expect(owner.getByTestId("account-connect")).toBeVisible();

  // A failed connection is explained in its own tab and on the page it was asked from.
  const failed = await owner.context().newPage();
  await failed.goto(`${clientUrl}/accounts/done?error=no_page`);
  await expect(failed.getByTestId("account-error")).toHaveText(en.accounts.errors.no_page);
  await expect(owner.getByTestId("account-error")).toHaveText(en.accounts.errors.no_page);
  await failed.close();

  // A viewer of the client sees the list, and no way to connect or disconnect.
  const email = uniqueEmail("viewer");
  const link = await inviteMember(owner, { agencyId, email, role: "viewer" });
  await signUp(viewer, { name: "Viewer User", email, password });
  await viewer.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(viewer, link);
  await owner.goto(clientUrl);
  await owner.getByTestId("assign-open").click();
  await owner.getByRole("checkbox", { name: /Viewer User/ }).click();
  await owner.getByTestId("assign-submit").click();
  await expect(owner.getByTestId("assign-dialog")).toBeHidden();
  await viewer.goto(profileUrl);
  await expect(viewer.getByTestId("client-accounts")).toBeVisible();
  await expect(viewer.locator('[data-testid="account-item"][data-platform="facebook"]')).toContainText("Nile Dental Giza");
  await expect(viewer.getByTestId("account-connect")).toHaveCount(0);
  await expect(viewer.getByTestId("account-disconnect")).toHaveCount(0);

  // Arabic: the section renders right to left.
  await owner.goto(profileUrl.replace("/en/", "/ar/"));
  await expect(owner.locator('[dir="rtl"] [data-testid="client-accounts"]')).toBeVisible();
  await expect(owner.locator('[data-testid="account-item"][data-platform="facebook"]')).toBeVisible();

  // Meta's deletion status page answers for an unknown code without a session.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/en/meta/deletion/zzzzzzzzzzzz");
  await expect(visitor.getByText(en.metaDeletion.unknown)).toBeVisible();

  // The deletion callback files only a request really signed with the Meta app's secret (the e2e app's is
  // playwright.config.ts's META_APP_SECRET).
  const signedBy = (secret: string) => {
    const payload = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", user_id: "e2e-nobody" })).toString("base64url");
    return `${createHmac("sha256", secret).update(payload).digest("base64url")}.${payload}`;
  };
  const forged = await visitor.request.post("/api/meta/data-deletion", { form: { signed_request: signedBy("not-the-secret") } });
  expect(forged.status()).toBe(400);
  const real = await visitor.request.post("/api/meta/data-deletion", { form: { signed_request: signedBy("test-secret") } });
  expect(real.status()).toBe(200);
  const { confirmation_code: code } = (await real.json()) as { confirmation_code: string };
  await visitor.goto(`/en/meta/deletion/${code}`);
  await expect(visitor.getByText(en.metaDeletion.pending)).toBeVisible();
});

// The worker reads the connected account (through the same fake Meta server) before the calendar is planned.
test("an Instagram calendar checks the connected account first, and the check cannot be re-run on its own", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Sara Owner", email: uniqueEmail("check"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(owner, agencyId, "Nile Dental");
  const profileUrl = `${clientUrl}?tab=profile`;
  await owner.goto(profileUrl);
  await connectPage(owner, 1);
  await expect(owner.locator('[data-testid="account-item"][data-platform="instagram"]')).toHaveAttribute("data-status", "connected");

  const runId = await startCalendar(owner, clientUrl);

  // The run page shows the check as a step of its own, between the plan and the specialists.
  await owner.reload();
  const check = owner.getByTestId("flow-node-check:account");
  await expect(check).toHaveAttribute("data-status", "completed");
  await expect(check).toContainText(en.runs.detail.steps.accountCheck);
  await check.click();
  await expect(owner.getByTestId("flow-details")).toHaveAttribute("data-step", "check:account");
  await expect(owner.getByTestId("flow-details-narrative")).toContainText("FAKE-MODEL-OUTPUT account summary.");
  // Re-running from the check is not offered (a re-run from the plan checks again); other boxes still offer it.
  await expect(owner.getByTestId("flow-rerun-open")).toHaveCount(0);
  await owner.getByTestId("flow-node-plan").click();
  await expect(owner.getByTestId("flow-rerun-open")).toBeVisible();

  // The report shows what the check found, tagged as coming from the account. The share page does not,
  // until the agency ticks the box.
  await saveBrandKit(owner, agencyId);
  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  const section = owner.getByTestId("report-account-check");
  await expect(section).toBeVisible();
  await expect(section).toContainText("FAKE-MODEL-OUTPUT finding");
  await expect(section).toContainText(en.reports.accountCheck.origin);
  const url = await shareLink(owner, agencyId, runId);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  await expect(visitor.getByTestId("shared-report")).toBeVisible();
  await expect(visitor.getByTestId("report-account-check")).toHaveCount(0);

  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  const visible = owner.getByTestId("account-check-visible");
  await expect(visible).not.toBeChecked();
  await showChecks(owner);
  await owner.reload();
  await expect(owner.getByTestId("account-check-visible")).toBeChecked();
  await visitor.reload();
  await expect(visitor.getByTestId("report-account-check")).toContainText("FAKE-MODEL-OUTPUT finding");
  // A skip line is for the agency, so it is never on the share page.
  await expect(visitor.getByTestId("report-account-check-skipped")).toHaveCount(0);
});

test("the start window asks for the accounts any work reads, never requires them, and stays open while one is connected", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Sara Owner", email: uniqueEmail("ask"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(owner, agencyId, "Nile Dental");
  await owner.goto(clientUrl);
  await owner.getByTestId("run-open").click();
  const ask = owner.getByTestId("run-accounts");

  // Marketing plans read both accounts; a sales kit without marketing's people is covered by the unit tests.
  await owner.getByTestId("run-type-option-paid_ads").click();
  await expect(ask).toHaveAttribute("data-state", "none");
  await expect(owner.getByTestId("run-accounts-optional")).toBeVisible();
  await expect(owner.getByTestId("run-start-submit")).toBeEnabled();

  // A calendar asks about its own channel, when GrowPin can read it.
  await owner.getByTestId("run-type-option-content_calendar").click();
  await expect(ask).toHaveCount(0);
  await owner.getByTestId("cal-channel-tiktok").click();
  await expect(owner.getByTestId("run-accounts-unsupported")).toBeVisible();
  await expect(owner.getByTestId("run-social-warning")).toBeVisible();
  await owner.getByTestId("cal-channel-blog").click();
  await expect(owner.getByTestId("run-social-links")).toHaveCount(0);
  await owner.getByTestId("cal-channel-instagram").click();
  await owner.getByTestId("cal-length-2w").click();
  await owner.locator("#runBrief").fill("Plan the next two weeks.");
  await expect(ask).toHaveAttribute("data-state", "none");

  // The sign-in has its own tab; this window sees the account when it ends, with every answer kept.
  await connectPage(owner, 1, "run-accounts-connect");
  await expect(ask).toHaveAttribute("data-state", "connected");
  await expect(ask).toContainText("@niledental");
  await expect(owner.getByTestId("cal-length-2w").getByRole("radio")).toBeChecked();
  await expect(owner.locator("#runBrief")).toHaveValue("Plan the next two weeks.");
  await owner.getByTestId("run-type-option-paid_ads").click();
  await expect(owner.getByTestId("run-account")).toHaveCount(2);
});

test("a calendar for a client with no account shows the skip to the agency only", async ({ browser }) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Sara Owner", email: uniqueEmail("noacct"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(owner, agencyId, "Nile Dental");
  const runId = await startCalendar(owner, clientUrl);
  await saveBrandKit(owner, agencyId);

  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  const skipped = owner.getByTestId("report-account-check-skipped");
  await expect(skipped).toContainText(en.reports.accountCheck.skipped.no_account);
  await expect(skipped.getByRole("link")).toHaveAttribute("href", /\/projects\/[0-9a-f-]{36}\?tab=profile#client-accounts$/);
  // Nothing to show the client, so no checkbox.
  await expect(owner.getByTestId("account-check-visible")).toHaveCount(0);

  const url = await shareLink(owner, agencyId, runId);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  await expect(visitor.getByTestId("shared-report")).toBeVisible();
  await expect(visitor.getByTestId("report-account-check")).toHaveCount(0);
  await expect(visitor.getByTestId("report-account-check-skipped")).toHaveCount(0);
});

test("links instead of a connected account are saved, called less accurate, and said so to the agency only", async ({ browser }) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Sara Owner", email: uniqueEmail("links"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(owner, agencyId, "Nile Dental");
  await saveBrandKit(owner, agencyId);
  answerInputsForTest(clientUrl.split("/").pop()!);
  await owner.goto(clientUrl);
  await owner.getByTestId("run-open").click();
  await owner.getByTestId("run-type-option-paid_ads").click();
  await expect(owner.getByTestId("run-social-warning")).toHaveCount(0);
  await owner.getByTestId("run-social-mode-links").click();
  await expect(owner.getByTestId("run-social-warning")).toBeVisible();
  await expect(owner.getByTestId("run-accounts-connect")).toHaveCount(0);

  // An address that is not one holds the start back.
  await owner.getByTestId("run-social-links").fill("http://");
  await owner.getByTestId("run-start-submit").click();
  await expect(owner.getByTestId("run-social-links-error")).toBeVisible();
  await owner.getByTestId("run-social-links").fill("instagram.com/niledental");
  await owner.getByTestId("run-start-submit").click();
  await owner.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runId = owner.url().split("/").pop()!;
  expect(runLocalJob("run", runId)).toBe("done");

  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  const note = owner.getByTestId("report-links-only");
  await expect(note).toContainText(en.reports.accountCheck.linksOnly);
  await expect(note.getByRole("link")).toHaveAttribute("href", /#client-accounts$/);
  await expect(owner.getByTestId("report-no-account")).toHaveCount(0);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(await shareLink(owner, agencyId, runId));
  await expect(visitor.getByTestId("shared-report")).toBeVisible();
  await expect(visitor.getByTestId("report-links-only")).toHaveCount(0);

  // Kept in the profile, so they are filled in next time.
  await owner.goto(clientUrl);
  await owner.getByTestId("run-open").click();
  await owner.getByTestId("run-type-option-paid_ads").click();
  await owner.getByTestId("run-social-mode-links").click();
  await expect(owner.getByTestId("run-social-links")).toHaveValue("https://instagram.com/niledental");
});

// Starts a paid ads plan, which only Marketing works on, and runs it.
async function runAdsPlan(page: Page, clientUrl: string): Promise<string> {
  answerInputsForTest(clientUrl.split("/").pop()!);
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-paid_ads").click();
  await page.locator("#runBrief").fill("Launch.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runId = page.url().split("/").pop()!;
  expect(runLocalJob("run", runId)).toBe("done");
  return runId;
}

test("a marketing plan reads both accounts and shows them", async ({ browser }) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Sara Owner", email: uniqueEmail("adsplan"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(owner, agencyId, "Nile Dental");
  const profileUrl = `${clientUrl}?tab=profile`;
  await owner.goto(profileUrl);
  await connectPage(owner, 1);
  const runId = await runAdsPlan(owner, clientUrl);

  // Each account is a step of its own, before Marketing's brief, and cannot be re-run alone.
  await owner.reload();
  await expect(owner.getByTestId("flow-node-brief:marketing")).toHaveAttribute("data-status", "completed");
  for (const platform of ["instagram", "facebook"] as const) {
    const node = owner.getByTestId(`flow-node-check:${platform}`);
    await expect(node).toHaveAttribute("data-status", "completed");
    await expect(node).toContainText(en.reports.accountCheck.platform[platform]);
    await node.click();
    await expect(owner.getByTestId("flow-details")).toHaveAttribute("data-step", `check:${platform}`);
    await expect(owner.getByTestId("flow-rerun-open")).toHaveCount(0);
  }

  // The report shows both, Instagram first, with the figures the accounts gave.
  const shows = async (page: Page) => {
    const checks = page.getByTestId("report-account-check");
    await expect(checks).toHaveCount(2);
    await expect(checks.nth(0)).toHaveAttribute("data-platform", "instagram");
    await expect(checks.nth(0).locator('[data-figure="views"]')).toContainText("52,300");
    await expect(checks.nth(0).locator('[data-figure="followers"]')).toContainText("4,200");
    await expect(checks.nth(1)).toHaveAttribute("data-platform", "facebook");
    await expect(checks.nth(1).locator('[data-figure="views"]')).toContainText("40,100");
  };
  await saveBrandKit(owner, agencyId);
  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  await shows(owner);
  await expect(owner.getByTestId("report-no-account")).toHaveCount(0);
  // The stand-in does not know Facebook's unique viewers, which is said, not shown as 0.
  await expect(owner.locator('[data-platform="facebook"] [data-figure="viewers"]')).toContainText("Not given by Facebook");
  await owner.goto(`/ar/app/${agencyId}/runs/${runId}/report`);
  await shows(owner);

  // The client sees neither until the agency ticks the box, then both.
  const url = await shareLink(owner, agencyId, runId);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  await expect(visitor.getByTestId("shared-report")).toBeVisible();
  await expect(visitor.getByTestId("report-account-check")).toHaveCount(0);
  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  await showChecks(owner);
  await visitor.reload();
  await shows(visitor);
  await visitor.goto(url.replace("/en/r/", "/ar/r/"));
  await shows(visitor);
});

test("a marketing plan with nothing connected says so to the agency only", async ({ browser }) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Sara Owner", email: uniqueEmail("adsnone"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(owner, agencyId, "Nile Dental");
  const runId = await runAdsPlan(owner, clientUrl);
  await saveBrandKit(owner, agencyId);
  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  const none = owner.getByTestId("report-no-account");
  await expect(none).toContainText(en.reports.accountCheck.noneConnected);
  await expect(none.getByRole("link")).toHaveAttribute("href", /\/projects\/[0-9a-f-]{36}\?tab=profile#client-accounts$/);
  await expect(owner.getByTestId("report-account-check")).toHaveCount(0);
  await expect(owner.getByTestId("account-check-visible")).toHaveCount(0);

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(await shareLink(owner, agencyId, runId));
  await expect(visitor.getByTestId("shared-report")).toBeVisible();
  await expect(visitor.getByTestId("report-no-account")).toHaveCount(0);
});
