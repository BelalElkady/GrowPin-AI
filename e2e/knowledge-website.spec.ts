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
const SITE = "http://127.0.0.1:3999";

// The read cooldown is per client, so each scenario below uses its own client and never waits.
async function read(page: Page, url: string) {
  await page.getByTestId("website-url").fill(url);
  await page.getByTestId("website-read").click();
}

test("website reading: pages, citation, failures, cooldown, viewer and Arabic", async ({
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
  const clientUrl = `${await createClient(owner, agencyId, "Nile Foods", `${SITE}/`)}?tab=profile`;
  await owner.goto(clientUrl);

  // The address is prefilled from the client; reading it lists the three pages as plain text
  await expect(owner.getByTestId("website-url")).toHaveValue(`${SITE}/`);
  await owner.getByTestId("website-read").click();
  const pages = owner.getByTestId("website-pages").locator("li");
  await expect(pages).toHaveCount(3);
  await expect(owner.getByTestId("website-pages")).toContainText(
    `${SITE}/pricing`,
  );
  await expect(owner.getByTestId("website-pages").locator("a")).toHaveCount(0);
  await expect(owner.getByTestId("website-error")).toHaveCount(0);

  // A second read of the same client inside the cooldown is refused and fetches nothing
  await read(owner, `${SITE}/down`);
  await expect(owner.getByTestId("website-error")).toContainText(
    "wait a moment",
  );
  await expect(pages).toHaveCount(3);
  // Editing the address clears the stale message
  await owner.getByTestId("website-url").fill(`${SITE}/`);
  await expect(owner.getByTestId("website-error")).toHaveCount(0);

  // The facts can cite the read: the saved label says so, with the host only
  await owner.getByTestId("profile-field-company").fill("Meal delivery");
  await owner.getByTestId("profile-source-company").selectOption("from_website");
  await expect(owner.getByTestId("profile-ref-company")).toContainText(
    "From website · 127.0.0.1",
  );
  await owner.getByTestId("client-save").click();
  await expect(owner.getByTestId("profile-saved-company")).toBeVisible();
  await expect(owner.getByTestId("profile-label-company")).toContainText(
    "From website",
  );

  // Saving the fact again keeps its snapshot reference
  await owner.reload();
  await expect(owner.getByTestId("profile-ref-company")).toContainText(
    "From website · 127.0.0.1",
  );
  await owner.getByTestId("profile-field-company").fill("Meal delivery co");
  await owner.getByTestId("client-save").click();
  await expect(owner.getByTestId("profile-saved-company")).toBeVisible();
  await owner.reload();
  await expect(owner.getByTestId("profile-label-company")).toContainText(
    "From website · 127.0.0.1",
  );

  // A viewer assigned to the client sees the pages but has no way to read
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
  await expect(viewer.getByTestId("website-panel")).toBeVisible();
  await expect(viewer.getByTestId("website-pages").locator("li")).toHaveCount(3);
  await expect(viewer.getByTestId("website-url")).toHaveCount(0);
  await expect(viewer.getByTestId("website-read")).toHaveCount(0);

  // A site that errors is recorded as a failed read with the translated reason only
  const down = `${await createClient(owner, agencyId, "Down Foods", `${SITE}/down`)}?tab=profile`;
  await owner.goto(down);
  await owner.getByTestId("website-read").click();
  await expect(owner.getByTestId("website-error")).toContainText(
    "could not reach",
  );
  await expect(owner.getByTestId("website-error")).not.toContainText("500");
  await expect(owner.getByTestId("website-pages")).toHaveCount(0);

  // An address outside the allow list is blocked, without naming anything internal
  const local = await createClient(owner, agencyId, "Local Foods", "http://localhost:3000/");
  await owner.goto(`${local}?tab=profile`);
  await owner.getByTestId("website-read").click();
  await expect(owner.getByTestId("website-error")).toContainText(
    "cannot be read",
  );
  await expect(owner.getByTestId("website-error")).not.toContainText(
    "localhost",
  );

  // Arabic: rtl page, Arabic labels, and the stored failure reason is translated
  await owner.goto(down.replace("/en/", "/ar/"));
  await expect(owner.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(owner.getByTestId("website-panel")).toContainText(
    /[؀-ۿ]/,
  );
  await expect(owner.getByTestId("website-error")).toContainText(
    /[؀-ۿ]/,
  );
  await expect(owner.getByTestId("website-read")).toContainText(
    /[؀-ۿ]/,
  );
});
