import { expect, test, type Page } from "@playwright/test";
import {
  acceptInvite,
  createAgency,
  createClient,
  inviteMember,
  signUp,
  uniqueEmail,
} from "./helpers";

const password = "Passw0rd!x";

async function joinAs(
  page: Page,
  owner: Page,
  agencyId: string,
  fullName: string,
  role: string,
) {
  const email = uniqueEmail(role);
  const link = await inviteMember(owner, { agencyId, email, role });
  await signUp(page, { name: fullName, email, password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(page, link);
}

test("clients: create, assign, visibility and permissions", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  const strategist = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();

  await signUp(owner, {
    name: "Sara Owner",
    email: uniqueEmail("owner"),
    password,
  });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });

  // Empty state on the list
  await owner.goto(`/en/app/${agencyId}/projects`);
  await expect(owner.getByTestId("clients-empty")).toBeVisible();

  const nileUrl = await createClient(
    owner,
    agencyId,
    "Nile Dental",
    "https://niledental.example",
  );
  const cairoUrl = await createClient(owner, agencyId, "Cairo Fit");

  // The website renders as a safe link
  await owner.goto(nileUrl);
  const link = owner.getByTestId("client-website").getByRole("link");
  await expect(link).toHaveAttribute("href", "https://niledental.example");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");

  // Invalid website is rejected before reaching the server
  await owner.goto(`/en/app/${agencyId}/projects/new`);
  await owner.locator("#clientName").fill("Bad Site");
  await owner.locator("#clientWebsite").fill("ftp://bad.example");
  await owner.locator("#projectCountry").selectOption("EG");
  await owner.getByTestId("setup-next").click();
  await expect(owner.getByTestId("client-error")).toBeVisible();

  await joinAs(strategist, owner, agencyId, "Strat User", "strategist");
  await joinAs(viewer, owner, agencyId, "Viewer User", "viewer");

  // Owner assigns the strategist to Nile Dental only
  await owner.goto(nileUrl);
  await owner.getByTestId("assign-open").click();
  await owner.getByRole("checkbox", { name: /Strat User/ }).click();
  await owner.getByTestId("assign-submit").click();
  await expect(owner.getByTestId("assign-dialog")).toBeHidden();
  await expect(owner.getByTestId("client-members")).toContainText("Strat User");

  // Strategist sees only Nile Dental; Cairo Fit is not found
  await strategist.goto(`/en/app/${agencyId}/projects`);
  await expect(strategist.getByTestId("client-row")).toHaveCount(1);
  await expect(strategist.getByTestId("client-table")).toContainText(
    "Nile Dental",
  );
  await expect(strategist.getByTestId("client-table")).not.toContainText(
    "Cairo Fit",
  );
  await strategist.goto(cairoUrl);
  await expect(strategist.getByTestId("client-not-found")).toBeVisible();

  // Strategist can edit the assigned client but cannot assign
  await strategist.goto(`${nileUrl}?tab=profile`);
  await expect(strategist.getByTestId("client-form")).toBeVisible();
  await expect(strategist.getByTestId("assign-open")).toHaveCount(0);

  // Strategist creates Bake Co and sees it (auto-assigned)
  await createClient(strategist, agencyId, "Bake Co");
  await strategist.goto(`/en/app/${agencyId}/projects`);
  await expect(strategist.getByTestId("client-row")).toHaveCount(2);
  await expect(strategist.getByTestId("client-table")).toContainText("Bake Co");

  // Viewer: nothing before assignment, then read-only after
  await viewer.goto(`/en/app/${agencyId}/projects`);
  await expect(viewer.getByTestId("clients-empty")).toBeVisible();
  await owner.goto(nileUrl);
  await owner.getByTestId("assign-open").click();
  await owner.getByRole("checkbox", { name: /Viewer User/ }).click();
  await owner.getByTestId("assign-submit").click();
  await expect(owner.getByTestId("assign-dialog")).toBeHidden();

  await viewer.goto(`/en/app/${agencyId}/projects`);
  await expect(viewer.getByTestId("client-table")).toContainText("Nile Dental");
  await expect(viewer.getByTestId("new-client")).toHaveCount(0);
  await viewer.goto(nileUrl);
  await expect(viewer.getByTestId("client-name")).toHaveText("Nile Dental");
  await viewer.goto(`${nileUrl}?tab=profile`);
  await expect(viewer.getByTestId("gaps-card")).toBeVisible();
  await expect(viewer.getByTestId("client-form")).toHaveCount(0);
  await expect(viewer.getByTestId("assign-open")).toHaveCount(0);
  await viewer.goto(`/en/app/${agencyId}/projects/new`);
  await expect(viewer.getByTestId("not-allowed")).toBeVisible();
  await expect(viewer.getByTestId("client-form")).toHaveCount(0);

  // Malformed id is not found
  await owner.goto(`/en/app/${agencyId}/projects/not-a-uuid`);
  await expect(owner.getByTestId("client-not-found")).toBeVisible();

  // Home count: 3 for the owner
  await owner.goto(`/en/app/${agencyId}`);
  await expect(owner.getByTestId("count-clients")).toHaveText("3");
});

test("a new client shows its setup steps; the list counts clients by readiness, filters by chip and searches by name", async ({ page }) => {
  // Two projects through the setup form, then many pages; the 30 s default is tight on a busy machine.
  test.setTimeout(90_000);
  await signUp(page, { name: "Search Owner", email: uniqueEmail("clientsearch"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Search Agency" });
  await createClient(page, agencyId, "Nile Dental");
  await createClient(page, agencyId, "Delta Bakery");

  // A new client's page shows the setup steps: added, with every required fact still to fill.
  await expect(page.getByTestId("client-setup-progress")).toHaveText("1 of 4 done");
  await expect(page.getByTestId("client-setup-added")).toHaveAttribute("data-done", "true");
  await expect(page.getByTestId("client-setup-facts")).toContainText("7 facts still missing");
  const clientPath = new URL(page.url()).pathname;
  await expect(page.getByTestId("client-setup-facts").getByRole("link")).toHaveAttribute("href", `${clientPath}?tab=profile#client-profile`);

  // The page opens on the overview; each tab shows only its own sections.
  await expect(page.getByTestId("client-tab-overview")).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("client-editor")).toHaveCount(0);
  await page.getByTestId("client-setup-facts").getByRole("link").click();
  await expect(page).toHaveURL(`${clientPath}?tab=profile#client-profile`);
  await expect(page.getByTestId("client-tab-profile")).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("client-tab-overview")).not.toHaveAttribute("aria-current");
  await expect(page.getByTestId("client-editor")).toBeVisible();
  await expect(page.getByTestId("client-setup")).toHaveCount(0);
  await page.getByTestId("client-tab-overview").click();
  await expect(page).toHaveURL(clientPath);
  await expect(page.getByTestId("client-setup")).toBeVisible();

  // An unknown tab is the overview, and the tabs work in Arabic.
  await page.goto(`${clientPath}?tab=nope`);
  await expect(page.getByTestId("client-tab-overview")).toHaveAttribute("aria-current", "page");
  await page.goto(`${clientPath.replace("/en/", "/ar/")}?tab=profile`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("client-tab-profile")).toContainText(/[\u0600-\u06FF]/);

  await page.goto(`/en/app/${agencyId}/projects`);
  // A new client is missing its required facts, so both count as missing facts.
  await expect(page.getByTestId("clients-count-all")).toHaveText("2");
  await expect(page.getByTestId("clients-count-ready")).toHaveText("0");
  await expect(page.getByTestId("clients-count-gaps")).toHaveText("2");

  await page.getByTestId("clients-chip-ready").click();
  await expect(page).toHaveURL(/view=ready/);
  await expect(page.getByTestId("clients-no-match")).toBeVisible();
  await page.getByTestId("clients-chip-all").click();
  await expect(page.getByTestId("client-row")).toHaveCount(2);

  await page.getByTestId("clients-search-input").fill("nile");
  await page.getByTestId("clients-search-input").press("Enter");
  await expect(page).toHaveURL(/q=nile/);
  await expect(page.getByTestId("client-row")).toHaveCount(1);
  await expect(page.getByTestId("client-table")).toContainText("Nile Dental");

  await page.getByTestId("clients-search-input").fill("nothing like it");
  await page.getByTestId("clients-search-input").press("Enter");
  await expect(page.getByTestId("clients-no-match")).toContainText("nothing like it");
});
