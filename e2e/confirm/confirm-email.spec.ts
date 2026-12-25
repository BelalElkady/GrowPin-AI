import { expect, test } from "@playwright/test";
import { createAgency, emailedLink, inviteMember, uniqueEmail } from "../helpers";

// Runs only through `npm run e2e:confirm` (local stack with confirmations ON).
const password = "Passw0rd!x";

test("sign-up confirmation from another device keeps the invite and the language", async ({
  browser,
}) => {
  const ownerCtx = await browser.newContext();
  const deviceA = await browser.newContext();
  const deviceB = await browser.newContext();
  const owner = await ownerCtx.newPage();
  const a = await deviceA.newPage();
  const b = await deviceB.newPage();

  // Owner signs up in Arabic, sees "check your email", confirms in the same browser
  const ownerEmail = uniqueEmail("cowner");
  await owner.goto("/ar/sign-up");
  await owner.locator("#fullName").fill("Owner");
  await owner.locator("#email").fill(ownerEmail);
  await owner.locator("#password").fill(password);
  await owner.getByTestId("auth-submit").click();
  await expect(owner.getByTestId("check-email")).toContainText(ownerEmail);
  await expect(owner.getByTestId("auth-error")).toHaveCount(0);
  await owner.goto(await emailedLink(ownerEmail));
  await owner.waitForURL(/\/ar\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Delta Studio", locale: "ar" });
  const inviteeEmail = uniqueEmail("cinv");
  const link = await inviteMember(owner, {
    agencyId,
    email: inviteeEmail,
    role: "strategist",
    locale: "ar",
  });
  expect(link).toMatch(/\/ar\/invite\/[0-9a-f-]{36}$/);
  const invitePath = new URL(link).pathname;

  // Device A: open the invite signed out and sign up through it
  await a.goto(link);
  await a.getByTestId("invite-sign-up").click();
  await a.waitForURL(/\/ar\/sign-up\?next=/);
  await a.locator("#fullName").fill("Invitee");
  await a.locator("#email").fill(inviteeEmail);
  await a.locator("#password").fill(password);
  await a.getByTestId("auth-submit").click();
  const notice = a.getByTestId("check-email");
  await expect(notice).toContainText(inviteeEmail);
  await expect(notice.locator("bdi")).toHaveText(inviteeEmail);

  // Device B (no cookies, no PKCE verifier): open the emailed link
  const confirm = await emailedLink(inviteeEmail);
  expect(confirm).toContain("/auth/confirm?token_hash=");
  await b.goto(confirm);
  await b.waitForURL((u) => u.pathname === invitePath);
  await expect(b.locator("html")).toHaveAttribute("dir", "rtl");
  await b.getByTestId("invite-accept").click();
  await b.waitForURL(new RegExp(`/ar/app/${agencyId}$`));
  await expect(b.getByTestId("agency-name")).toHaveText("Delta Studio");

  // The used link fails safely with a translated message, keeping the locale
  const deviceC = await browser.newContext();
  const c = await deviceC.newPage();
  await c.goto(confirm);
  await c.waitForURL(/\/ar\/sign-in\?error=confirm_failed/);
  await expect(c.getByTestId("auth-notice")).toBeVisible();

  await ownerCtx.close();
  await deviceA.close();
  await deviceB.close();
  await deviceC.close();
});
