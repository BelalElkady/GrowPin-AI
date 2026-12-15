import { expect, test } from "@playwright/test";
import en from "../messages/en.json" with { type: "json" };
import {
  acceptInvite,
  createAgency,
  createClient,
  inviteMember,
  signUp,
  uniqueEmail,
} from "./helpers";

const password = "Passw0rd!x";

// Meta's sign-in is played by the fake server on :3998 (e2e/fixtures/meta-server.mjs).
test("connected accounts: connect Instagram and a Facebook Page, disconnect, read-only viewers, Arabic", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const owner = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();

  await signUp(owner, { name: "Sara Owner", email: uniqueEmail("owner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });
  const clientUrl = await createClient(owner, agencyId, "Nile Dental");
  const section = owner.getByTestId("client-accounts");
  await expect(section).toBeVisible();
  await expect(section.getByTestId("account-item")).toHaveCount(0);

  // Instagram: Meta's sign-in sends the owner back to the client page with the account connected.
  await owner.getByTestId("account-connect-instagram").click();
  await owner.waitForURL(`${clientUrl}#client-accounts`);
  const instagram = owner.locator('[data-testid="account-item"][data-platform="instagram"]');
  await expect(instagram).toHaveAttribute("data-status", "connected");
  await expect(instagram).toContainText("niledental");
  await expect(owner.getByTestId("account-error")).toHaveCount(0);

  // Facebook: two Pages, so the owner picks one on the choose page.
  await owner.getByTestId("account-connect-facebook").click();
  await owner.waitForURL(/\/accounts\/choose\?choice=[0-9a-f-]{36}$/);
  const options = owner.getByTestId("account-page-option");
  await expect(options).toHaveCount(2);
  await options.nth(1).click();
  await owner.getByTestId("account-page-choose").click();
  await owner.waitForURL(`${clientUrl}#client-accounts`);
  const facebook = owner.locator('[data-testid="account-item"][data-platform="facebook"]');
  await expect(facebook).toHaveAttribute("data-status", "connected");
  await expect(facebook).toContainText("Nile Dental Giza");
  await expect(facebook).not.toContainText("Nile Dental Cairo");

  // Disconnecting asks first, then removes the account.
  await instagram.getByTestId("account-disconnect").click();
  await owner.getByTestId("account-disconnect-confirm").click();
  await expect(instagram).toHaveCount(0);
  await expect(facebook).toBeVisible();
  await expect(owner.getByTestId("account-connect-instagram")).toBeVisible();

  // A failed connection is explained on the client page.
  await owner.goto(`${clientUrl}?account_error=personal_account#client-accounts`);
  await expect(owner.getByTestId("account-error")).toHaveText(en.accounts.errors.personal_account);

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
  await viewer.goto(clientUrl);
  await expect(viewer.getByTestId("client-accounts")).toBeVisible();
  await expect(viewer.locator('[data-testid="account-item"][data-platform="facebook"]')).toContainText("Nile Dental Giza");
  await expect(viewer.getByTestId("account-connect-instagram")).toHaveCount(0);
  await expect(viewer.getByTestId("account-connect-facebook")).toHaveCount(0);
  await expect(viewer.getByTestId("account-disconnect")).toHaveCount(0);

  // Arabic: the section renders right to left.
  await owner.goto(clientUrl.replace("/en/", "/ar/"));
  await expect(owner.locator('[dir="rtl"] [data-testid="client-accounts"]')).toBeVisible();
  await expect(owner.locator('[data-testid="account-item"][data-platform="facebook"]')).toBeVisible();

  // Meta's deletion status page answers for an unknown code without a session.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto("/en/meta/deletion/zzzzzzzzzzzz");
  await expect(visitor.getByText(en.metaDeletion.unknown)).toBeVisible();
});
