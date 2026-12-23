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

async function saveField(
  page: Page,
  key: string,
  value: string,
  source: string,
) {
  await page.getByTestId(`profile-field-${key}`).fill(value);
  await page.getByTestId(`profile-source-${key}`).selectOption(source);
  await page.getByTestId("client-save").click();
  await expect(page.getByTestId(`profile-saved-${key}`)).toBeVisible();
}

test("client profile: facts with sources, gaps and read-only view", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();

  await signUp(owner, {
    name: "Sara Owner",
    email: uniqueEmail("owner"),
    password,
  });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const pageUrl = await createClient(owner, agencyId, "Nile Foods");
  const clientId = pageUrl.split("/").pop()!;
  const clientUrl = `${pageUrl}?tab=profile`;
  await owner.goto(clientUrl);

  await expect(owner.getByTestId("gaps-card")).toBeVisible();
  await expect(owner.getByTestId("gaps-count")).toHaveText("7");
  // The provenance select has an accessible name
  await expect(
    owner.getByRole("combobox", { name: "Source", exact: true }).first(),
  ).toBeVisible();

  // Fill a required field: the gap disappears
  await saveField(owner, "industry", "Food delivery", "client_provided");
  await expect(owner.getByTestId("gaps-count")).toHaveText("6");
  await expect(owner.getByTestId("gap-industry")).toHaveCount(0);

  // One save button writes every changed input, the client's name included
  await expect(owner.getByTestId("client-save")).toBeDisabled();
  await owner.locator("#clientName").fill("Nile Foods Co");
  await owner.getByTestId("profile-field-sub_industry").fill("Meal kits");
  await owner.getByTestId("profile-field-sales_cycle").fill("2 weeks");
  await expect(owner.getByTestId("client-save-status")).toHaveText("3 unsaved changes");
  await owner.getByTestId("client-save").click();
  await expect(owner.getByTestId("profile-saved-sub_industry")).toBeVisible();
  await expect(owner.getByTestId("client-save-status")).toHaveText("No unsaved changes");
  await owner.reload();
  await expect(owner.getByTestId("client-name")).toHaveText("Nile Foods Co");
  await expect(owner.getByTestId("profile-field-sub_industry")).toHaveValue("Meal kits");
  await expect(owner.getByTestId("profile-field-sales_cycle")).toHaveValue("2 weeks");

  // An input that cannot be saved stops the whole save and is marked
  await owner.getByTestId("profile-field-sales_cycle").fill("3 weeks");
  await owner.getByTestId("profile-field-products").fill("Box | cheap");
  await owner.getByTestId("client-save").click();
  await expect(owner.getByTestId("profile-error-products")).toBeVisible();
  await owner.reload();
  await expect(owner.getByTestId("profile-field-sales_cycle")).toHaveValue("2 weeks");

  // A field marked missing stays a gap and its value input is disabled
  await owner.getByTestId("profile-source-objectives").selectOption("missing");
  await expect(owner.getByTestId("profile-field-objectives")).toBeDisabled();
  await owner.getByTestId("client-save").click();
  await expect(owner.getByTestId("profile-saved-objectives")).toBeVisible();
  await expect(owner.getByTestId("gap-objectives")).toBeVisible();
  await expect(owner.getByTestId("gap-objectives")).toContainText(
    "marked as missing",
  );
  await expect(owner.getByTestId("gaps-count")).toHaveText("6");

  // The clients list shows the gap count
  await owner.goto(`/en/app/${agencyId}/projects`);
  await expect(
    owner.getByTestId(`client-gaps-badge-${clientId}`),
  ).toContainText("6");

  // Same flow in Arabic: rtl page and an Arabic source label
  await owner.goto(`/ar/app/${agencyId}/projects/${clientId}?tab=profile`);
  await expect(owner.locator("html")).toHaveAttribute("dir", "rtl");
  await saveField(owner, "industry", "توصيل الطعام", "client_provided");
  await expect(owner.getByTestId("profile-label-industry")).toContainText(
    /[\u0600-\u06FF]/,
  );
  await expect(owner.getByTestId("profile-label-industry")).not.toContainText(
    "Client provided",
  );

  // A viewer assigned to the client sees values but cannot edit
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

  await viewer.goto(clientUrl);
  await expect(viewer.getByTestId("profile-value-industry")).toContainText(
    "توصيل الطعام",
  );
  await expect(viewer.getByTestId("client-save")).toHaveCount(0);
  await expect(viewer.getByTestId("profile-field-industry")).toHaveCount(0);
});
