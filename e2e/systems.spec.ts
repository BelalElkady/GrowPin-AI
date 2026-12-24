import { expect, test, type Page } from "@playwright/test";
import ar from "../messages/ar.json" with { type: "json" };
import en from "../messages/en.json" with { type: "json" };
import { acceptInvite, assignForTest, createAgency, createClient, inviteMember, localServiceClient, runLocalJob, signUp, systemIdForTest, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

async function ownerWithProject(page: Page): Promise<{ agencyId: string; clientUrl: string; projectId: string }> {
  await signUp(page, { name: "Sara Owner", email: uniqueEmail("sys"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Nile Digital" });
  const clientUrl = await createClient(page, agencyId, "Nile Dental");
  return { agencyId, clientUrl, projectId: clientUrl.split("/").pop()! };
}

// Pastes a key and has the worker read the system once. The page finds out by itself.
async function connect(page: Page, projectId: string, key: string, open: "system-connect-hubspot" | "system-replace", result: string): Promise<void> {
  await page.getByTestId(open).click();
  await page.getByTestId("system-key").fill(key);
  await page.getByTestId("system-save").click();
  await expect(page.getByTestId("system-form")).toHaveCount(0);
  await expect(page.getByTestId("system-item")).toHaveAttribute("data-status", "checking");
  expect(runLocalJob("system", systemIdForTest(projectId))).toBe(result);
}

test("HubSpot: a refused key, a good one, its totals, a run that uses them, and disconnecting", async ({ page }) => {
  test.setTimeout(180_000);
  const { clientUrl, projectId } = await ownerWithProject(page);
  await page.goto(`${clientUrl}?tab=profile`);
  await expect(page.getByTestId("system-item")).toHaveCount(0);

  // What cannot be a key is refused before anything is stored.
  await page.getByTestId("system-connect-hubspot").click();
  await expect(page.getByTestId("system-form")).toContainText("crm.objects.deals.read");
  await page.getByTestId("system-key").fill("two words");
  await page.getByTestId("system-save").click();
  await expect(page.getByTestId("system-form-error")).toHaveText(en.systems.keyInvalid);
  await page.getByRole("button", { name: en.common.cancel }).click();

  await connect(page, projectId, "wrong-key", "system-connect-hubspot", "failed");
  const item = page.getByTestId("system-item");
  await expect(item).toHaveAttribute("data-status", "attention");
  await expect(page.getByTestId("system-reason")).toContainText(en.systems.error.key_refused);

  await connect(page, projectId, "noscope", "system-replace", "failed");
  await expect(page.getByTestId("system-reason")).toHaveAttribute("data-reason", "access_missing");

  await connect(page, projectId, "pat-good-5512", "system-replace", "read");
  await expect(item).toHaveAttribute("data-status", "connected");
  await expect(page.getByTestId("system-open")).toContainText("2");
  await expect(page.getByTestId("system-open")).toContainText("60,000 EGP");
  await expect(page.getByTestId("system-won")).toContainText("90,000 EGP");
  await expect(page.getByTestId("system-won")).toContainText(en.systems.wonHint);
  await expect(page.getByTestId("system-winRate")).toContainText("75%");
  await expect(page.getByTestId("system-average")).toContainText("30,000 EGP");
  await expect(page.getByTestId("system-cycle")).toContainText("10 days");
  await expect(item).toContainText(en.systems.look);
  // Neither the key nor a deal's name is anywhere in the page.
  await page.reload();
  const html = await page.content();
  expect(html).not.toContain("PRIVATE-DEAL-NAME");
  expect(html).not.toContain("pat-good-5512");

  // One refresh is fine, a second right after is not.
  await page.getByTestId("system-refresh").click();
  await expect(item).toHaveAttribute("data-status", "checking");
  expect(runLocalJob("system", systemIdForTest(projectId))).toBe("read");
  await expect(item).toHaveAttribute("data-status", "connected");
  await page.getByTestId("system-refresh").click();
  await expect(page.getByTestId("system-action-error")).toHaveText(en.systems.refreshSoon);

  // A run keeps the figures it started with.
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-content_calendar").click();
  await page.getByTestId("cal-channel-linkedin").click();
  await page.getByTestId("cal-length-2w").click();
  await page.getByTestId("cal-perweek-2").click();
  await page.getByTestId("cal-language-en").click();
  await page.locator("#runBrief").fill("Plan the next two weeks.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runId = page.url().split("/").pop()!;
  expect(runLocalJob("run", runId)).toBe("done");
  const { data } = await localServiceClient().from("runs").select("context_snapshot").eq("id", runId).single();
  expect((data!.context_snapshot as { systems: { figures: { provider: string; closed: number } }[] }).systems[0].figures).toMatchObject({ provider: "hubspot", closed: 4 });

  await page.goto(`${clientUrl}?tab=profile`);
  await page.getByTestId("system-disconnect").click();
  await page.getByTestId("system-disconnect-confirm").click();
  await expect(item).toHaveCount(0);
  await expect(page.getByTestId("system-connect-hubspot")).toBeVisible();
});

test("a key that sees no deals is explained; a viewer sees the state and no buttons; Arabic", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const { agencyId, clientUrl, projectId } = await ownerWithProject(page);
  await page.goto(`${clientUrl}?tab=profile`);
  // A refresh that fails keeps the figures, and says that it failed.
  await connect(page, projectId, `once-${projectId}`, "system-connect-hubspot", "read");
  await expect(page.getByTestId("system-item")).toHaveAttribute("data-status", "connected");
  await expect(page.getByTestId("system-reason")).toHaveCount(0);
  await page.getByTestId("system-refresh").click();
  await expect(page.getByTestId("system-item")).toHaveAttribute("data-status", "checking");
  expect(runLocalJob("system", systemIdForTest(projectId))).toBe("failed");
  await expect(page.getByTestId("system-item")).toHaveAttribute("data-status", "connected");
  await expect(page.getByTestId("system-reason")).toContainText(en.systems.lastTry);
  await expect(page.getByTestId("system-open")).toContainText("60,000 EGP");

  await connect(page, projectId, "empty", "system-replace", "read");
  await expect(page.getByTestId("system-empty")).toHaveText(en.systems.empty);
  await expect(page.getByTestId("system-totals")).toHaveCount(0);

  const email = uniqueEmail("sys-viewer");
  const link = await inviteMember(page, { agencyId, email, role: "viewer" });
  const viewer = await (await browser.newContext()).newPage();
  await signUp(viewer, { name: "Vera Viewer", email, password });
  await viewer.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(viewer, link);
  assignForTest(projectId, email);
  await viewer.goto(`${clientUrl}?tab=profile`);
  await expect(viewer.getByTestId("system-item")).toHaveAttribute("data-status", "connected");
  for (const id of ["system-refresh", "system-replace", "system-disconnect"]) await expect(viewer.getByTestId(id)).toHaveCount(0);

  await page.goto(`${clientUrl.replace("/en/", "/ar/")}?tab=profile`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("system-empty")).toHaveText(ar.systems.empty);
  await page.getByTestId("system-replace").click();
  await expect(page.getByTestId("system-form")).toContainText(ar.systems.steps.hubspot[1]);
});

// Fills the Odoo form, and has the worker read the system once.
async function connectOdoo(page: Page, projectId: string, open: "system-connect-odoo" | "system-replace", v: { key: string; database: string }, result: string): Promise<void> {
  const item = page.locator('[data-testid="system-item"][data-provider="odoo"]');
  await (open === "system-replace" ? item.getByTestId(open) : page.getByTestId(open)).click();
  // What people paste is the page they are on.
  await page.getByTestId("system-address").fill("http://127.0.0.1:3997/odoo/crm?view=kanban");
  await page.getByTestId("system-database").fill(v.database);
  await page.getByTestId("system-login").fill("growpin@nile.test");
  await page.getByTestId("system-key").fill(v.key);
  await page.getByTestId("system-save").click();
  await expect(page.getByTestId("system-form")).toHaveCount(0);
  await expect(item).toHaveAttribute("data-status", "checking");
  expect(runLocalJob("system", systemIdForTest(projectId, "odoo"))).toBe(result);
}

test("Odoo: its form, a refused key, version 19 and 18, orders it may not read, beside HubSpot, and in Arabic", async ({ page }) => {
  test.setTimeout(180_000);
  const { clientUrl, projectId } = await ownerWithProject(page);
  await page.goto(`${clientUrl}?tab=profile`);
  const item = page.locator('[data-testid="system-item"][data-provider="odoo"]');

  // The form says what a standard role can do, and refuses an address and a date that cannot be right.
  await page.getByTestId("system-connect-odoo").click();
  await expect(page.getByTestId("system-odoo-warning")).toHaveText(en.systems.odooWrites);
  await page.getByTestId("system-address").fill("http://nile.odoo.com");
  await page.getByTestId("system-database").fill("nile");
  await page.getByTestId("system-login").fill("growpin@nile.test");
  await page.getByTestId("system-key").fill("k");
  await page.getByTestId("system-save").click();
  await expect(page.getByTestId("system-form-error")).toHaveText(en.systems.odoo.invalid);
  await page.getByTestId("system-address").fill("nile.odoo.com");
  await page.getByTestId("system-expiresOn").fill("2020-01-01");
  await page.getByTestId("system-save").click();
  await expect(page.getByTestId("system-form-error")).toHaveText(en.systems.odoo.invalid);
  await page.getByRole("button", { name: en.common.cancel }).click();

  await connectOdoo(page, projectId, "system-connect-odoo", { key: "wrong", database: "v19" }, "failed");
  await expect(item.getByTestId("system-reason")).toHaveText(en.systems.odooError.key_refused);

  await connectOdoo(page, projectId, "system-replace", { key: "odoo-good-7731", database: "v19" }, "read");
  const totals = async () => {
    await expect(item).toHaveAttribute("data-status", "connected");
    await expect(item.getByTestId("system-open")).toContainText("210,000 EGP");
    await expect(item.getByTestId("system-winRate")).toContainText("75%");
    await expect(item.getByTestId("system-average")).toContainText("20,000 EGP");
    await expect(item.getByTestId("system-cycle")).toContainText("21 days");
    await expect(item.getByTestId("system-revenue")).toContainText("120,000 EGP");
    await expect(item.getByTestId("system-products")).toContainText("Dental chair");
    await expect(item.getByTestId("system-unavailable")).toHaveCount(0);
  };
  await totals();
  await page.reload();
  const html = await page.content();
  for (const secret of ["odoo-good-7731", "growpin@nile.test", "127.0.0.1:3997"]) expect(html).not.toContain(secret);

  await connectOdoo(page, projectId, "system-replace", { key: "odoo-good-7731", database: "v18" }, "read");
  await totals();

  await connectOdoo(page, projectId, "system-replace", { key: "odoo-good-7731", database: "noorders" }, "read");
  await expect(item.getByTestId("system-unavailable")).toHaveText("Not available because the key has no access: revenue and products.");
  await expect(item.getByTestId("system-revenue")).toHaveCount(0);

  // Both at once, each with its own figures.
  await page.getByTestId("system-connect-hubspot").click();
  await page.getByTestId("system-key").fill("pat-good-5512");
  await page.getByTestId("system-save").click();
  await expect(page.getByTestId("system-item")).toHaveCount(2);
  expect(runLocalJob("system", systemIdForTest(projectId))).toBe("read");
  await expect(page.locator('[data-provider="hubspot"]').getByTestId("system-open")).toContainText("60,000 EGP");
  await expect(item.getByTestId("system-open")).toContainText("210,000 EGP");

  await page.goto(`${clientUrl.replace("/en/", "/ar/")}?tab=profile`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await item.getByTestId("system-replace").click();
  await expect(page.getByTestId("system-form")).toContainText(ar.systems.steps.odoo[1]);
  await expect(page.getByTestId("system-odoo-warning")).toHaveText(ar.systems.odooWrites);
});
