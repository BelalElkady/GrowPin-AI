import { expect, test, type Page } from "@playwright/test";
import ar from "../messages/ar.json" with { type: "json" };
import en from "../messages/en.json" with { type: "json" };
import { acceptInvite, assignForTest, createAgency, createClient, inviteMember, signUp, uniqueEmail, waitingRunForTest } from "./helpers";

const password = "Passw0rd!x";
const idOf = (url: string) => /projects\/([0-9a-f-]{36})/.exec(url)![1]!;

async function owner(page: Page, name: string) {
  await signUp(page, { name: "Dina Owner", email: uniqueEmail("delowner"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  return createAgency(page, { name });
}

async function openMenu(page: Page, id: string, item: "project-edit" | "project-delete") {
  await page.getByTestId(`project-menu-${id}`).click();
  await page.getByTestId(item).click();
}

test("a project is edited from the list, and deleted only when the box is ticked and its name typed", async ({ page }) => {
  test.setTimeout(90_000);
  const agencyId = await owner(page, "Delete Agency");
  const id = idOf(await createClient(page, agencyId, "Nile Dental"));
  await createClient(page, agencyId, "Cairo Fit");
  await page.goto(`/en/app/${agencyId}/projects`);

  await openMenu(page, id, "project-edit");
  await page.locator("#editProjectName").fill("");
  await page.getByTestId("project-edit-submit").click();
  await expect(page.getByTestId("project-edit-error")).toBeVisible();
  await page.locator("#editProjectName").fill("Nile Smile");
  await page.locator("#editProjectWebsite").fill("nile.example");
  await page.getByTestId("project-edit-submit").click();
  await expect(page.getByTestId("project-edit-dialog")).toBeHidden();
  const row = page.getByTestId("client-row").filter({ hasText: "Nile Smile" });
  await expect(row.getByRole("link", { name: "https://nile.example" })).toBeVisible();

  await openMenu(page, id, "project-delete");
  await expect(page.getByTestId("project-delete-contents")).toBeVisible();
  await expect(page.getByTestId("project-delete-cancel")).toBeFocused();
  const submit = page.getByTestId("project-delete-submit");
  await expect(submit).toBeDisabled();
  await page.locator("#deleteProjectName").fill("Nile Smile");
  await expect(submit).toBeDisabled();
  await page.getByTestId("project-delete-understood").click();
  await expect(submit).toBeEnabled();
  await page.locator("#deleteProjectName").fill("nile smile");
  await expect(submit).toBeDisabled();

  // Cancelling forgets the confirmation.
  await page.getByTestId("project-delete-cancel").click();
  await expect(page.getByTestId("project-delete-dialog")).toBeHidden();
  await openMenu(page, id, "project-delete");
  await expect(page.getByTestId("project-delete-understood")).not.toBeChecked();
  await expect(page.locator("#deleteProjectName")).toHaveValue("");

  await page.getByTestId("project-delete-understood").click();
  await page.locator("#deleteProjectName").fill("Nile Smile");
  await submit.click();
  await expect(page.getByText(en.projects.actions.deleted)).toBeVisible();
  await expect(page.getByTestId("client-row")).toHaveCount(1);
  await expect(page.getByTestId("client-table")).toContainText("Cairo Fit");
  await page.goto(`/en/app/${agencyId}/projects/${id}`);
  await expect(page.getByTestId("client-not-found")).toBeVisible();
});

test("a window reopened while it is still closing can be used", async ({ page }) => {
  const agencyId = await owner(page, "Reopen Agency");
  const id = idOf(await createClient(page, agencyId, "Nile Dental"));
  await page.goto(`/en/app/${agencyId}/projects`);
  await openMenu(page, id, "project-delete");
  await expect(page.getByTestId("project-delete-contents")).toBeVisible();

  // Every animation runs 20 times slower, so the moment between the backdrop and the window going lasts seconds.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.05 });
  await page.getByTestId("project-delete-cancel").click();
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(0, { timeout: 15_000 });
  await page.getByTestId(`project-menu-${id}`).focus();
  await page.keyboard.press("Enter");
  await page.getByTestId("project-delete").dispatchEvent("click");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });

  await page.getByTestId("project-delete-understood").click({ timeout: 10_000 });
  await expect(page.getByTestId("project-delete-understood")).toBeChecked();
});

test("a project whose team is working is kept; in Arabic it is deleted from its own page once the run is cancelled", async ({ page }) => {
  test.setTimeout(90_000);
  const agencyId = await owner(page, "Busy Agency");
  const id = idOf(await createClient(page, agencyId, "مقهى النيل"));
  await page.goto(`/ar/app/${agencyId}/projects/${id}`);

  // A run that starts while the window is open: the database refuses.
  await openMenu(page, id, "project-delete");
  await page.getByTestId("project-delete-understood").click();
  await page.locator("#deleteProjectName").fill("مقهى النيل");
  waitingRunForTest(id, "add");
  await page.getByTestId("project-delete-submit").click();
  await expect(page.getByTestId("project-delete-error")).toHaveText(ar.errors.project_busy);
  await page.getByTestId("project-delete-cancel").click();

  // Opened again, the window says so from the start.
  await openMenu(page, id, "project-delete");
  await expect(page.getByTestId("project-delete-busy")).toHaveText(ar.errors.project_busy);
  await expect(page.getByTestId("project-delete-submit")).toBeDisabled();
  await page.getByTestId("project-delete-cancel").click();

  waitingRunForTest(id, "cancel");
  await openMenu(page, id, "project-delete");
  await page.getByTestId("project-delete-understood").click();
  await page.locator("#deleteProjectName").fill("مقهى النيل");
  await page.getByTestId("project-delete-submit").click();
  await page.waitForURL(new RegExp(`/ar/app/${agencyId}/projects$`));
  await expect(page.getByTestId("clients-empty")).toBeVisible();
});

test("a strategist can edit but not delete, and a viewer has no menu", async ({ browser }) => {
  test.setTimeout(120_000);
  const boss = await (await browser.newContext()).newPage();
  const agencyId = await owner(boss, "Roles Agency");
  const url = await createClient(boss, agencyId, "Nile Dental");
  const id = idOf(url);
  for (const role of ["strategist", "viewer"]) {
    const page = await (await browser.newContext()).newPage();
    const email = uniqueEmail(role);
    const link = await inviteMember(boss, { agencyId, email, role });
    await signUp(page, { name: `A ${role}`, email, password });
    await page.waitForURL(/\/en\/app\/new-agency$/);
    await acceptInvite(page, link);
    assignForTest(id, email);
    for (const address of [`/en/app/${agencyId}/projects`, url]) {
      await page.goto(address);
      await expect(page.getByText("Nile Dental").first()).toBeVisible();
      if (role === "viewer") {
        await expect(page.getByTestId(`project-menu-${id}`)).toHaveCount(0);
        continue;
      }
      await page.getByTestId(`project-menu-${id}`).click();
      await expect(page.getByTestId("project-edit")).toBeVisible();
      await expect(page.getByTestId("project-delete")).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
  }
});
