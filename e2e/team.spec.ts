import { expect, test } from "@playwright/test";
import {
  acceptInvite,
  createAgency,
  inviteMember,
  signUp,
  uniqueEmail,
} from "./helpers";

const password = "Passw0rd!x";

test("invite, accept, mismatch, role change, removal and revoke", async ({
  browser,
}) => {
  // A long journey with two browsers; the 30 s default is too tight on a busy machine.
  test.setTimeout(90_000);
  const ownerCtx = await browser.newContext();
  const inviteeCtx = await browser.newContext();
  const strangerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  const invitee = await inviteeCtx.newPage();
  const stranger = await strangerCtx.newPage();

  // Owner creates an agency
  await signUp(owner, {
    name: "Sara Owner",
    email: uniqueEmail("owner"),
    password,
  });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Nile Digital" });

  // Invite with a mixed-case, padded email as Strategist
  const inviteeEmail = uniqueEmail("inv");
  const link = await inviteMember(owner, {
    agencyId,
    email: `  ${inviteeEmail.slice(0, 3).toUpperCase()}${inviteeEmail.slice(3)}  `,
    role: "strategist",
  });
  expect(link).toMatch(/\/en\/invite\/[0-9a-f-]{36}$/);

  // Invitee opens it signed out, sees the preview and signs up via next
  await invitee.goto(link);
  await expect(invitee.getByTestId("invite-title")).toHaveText(
    "Join Nile Digital as Strategist",
  );
  await invitee.getByTestId("invite-sign-up").click();
  await invitee.waitForURL(/\/sign-up\?next=/);
  await invitee.locator("#fullName").fill("Invited User");
  await invitee.locator("#email").fill(inviteeEmail);
  await invitee.locator("#password").fill(password);
  await invitee.getByTestId("auth-submit").click();
  await invitee.waitForURL(/\/en\/invite\/[0-9a-f-]{36}$/);
  await invitee.getByTestId("invite-accept").click();
  await invitee.waitForURL(new RegExp(`/en/app/${agencyId}$`));
  await expect(invitee.getByTestId("agency-name")).toHaveText("Nile Digital");

  // The same link again shows "used"
  await invitee.goto(link);
  await expect(invitee.getByTestId("invite-status")).toHaveAttribute(
    "data-status",
    "used",
  );

  // A third user with another email gets the mismatch error
  const freshLink = await inviteMember(owner, {
    agencyId,
    email: uniqueEmail("someone"),
    role: "viewer",
  });
  await signUp(stranger, {
    name: "Stranger",
    email: uniqueEmail("stranger"),
    password,
  });
  await stranger.waitForURL(/\/en\/app\/new-agency$/);
  await stranger.goto(freshLink);
  await stranger.getByTestId("invite-accept").click();
  await expect(stranger.getByTestId("invite-accept-error")).toContainText(
    "different email address",
  );
  await expect(stranger.getByTestId("invite-signed-in-as")).toContainText(
    "@example.com",
  );
  await expect(stranger.getByTestId("invite-switch-account")).toBeVisible();

  // Owner changes the invitee to Viewer; the invitee loses the invite button
  await owner.goto(`/en/app/${agencyId}/team`);
  await expect(owner.getByTestId(`member-${inviteeEmail}`)).toBeVisible();
  await owner.getByTestId(`role-select-${inviteeEmail}`).click();
  await owner.getByTestId("role-option-viewer").click();
  await expect(owner.getByTestId(`role-select-${inviteeEmail}`)).toContainText(
    "Viewer",
  );
  await invitee.goto(`/en/app/${agencyId}/team`);
  await expect(invitee.getByTestId(`member-${inviteeEmail}`)).toBeVisible();
  await expect(invitee.getByTestId("invite-open")).toHaveCount(0);
  await expect(invitee.getByTestId("pending-invitations")).toHaveCount(0);

  // Owner revokes the pending invitation; its link shows "revoked"
  await owner.reload();
  const pendingRow = owner.locator('[data-testid^="invitation-"]').first();
  await expect(pendingRow).toBeVisible();
  await pendingRow.locator('[data-testid^="revoke-"]').click();
  await expect(owner.locator('[data-testid^="invitation-"]')).toHaveCount(0);
  await stranger.goto(freshLink);
  await expect(stranger.getByTestId("invite-status")).toHaveAttribute(
    "data-status",
    "revoked",
  );

  // Owner removes the invitee; no access afterwards
  await owner.getByTestId(`remove-${inviteeEmail}`).click();
  const dialog = owner.getByTestId("confirm-member-dialog");
  await expect(dialog).toContainText("Invited User");
  await expect(dialog).toContainText("project assignments will be removed");
  // Cancelling keeps the member
  await owner.getByTestId("confirm-member-cancel").click();
  await expect(dialog).toHaveCount(0);
  await expect(owner.getByTestId(`member-${inviteeEmail}`)).toBeVisible();
  await owner.getByTestId(`remove-${inviteeEmail}`).click();
  await owner.getByTestId("confirm-member-action").click();
  await expect(owner.getByTestId(`member-${inviteeEmail}`)).toHaveCount(0);
  await invitee.goto(`/en/app/${agencyId}`);
  await expect(invitee.getByTestId("no-access")).toBeVisible();
  await invitee.goto("/en/app");
  await expect(invitee).toHaveURL(/\/en\/app\/new-agency$/);

  await ownerCtx.close();
  await inviteeCtx.close();
  await strangerCtx.close();
});

test("an unknown invite token shows the unknown message", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/en/invite/not-a-token");
  await expect(page.getByTestId("invite-status")).toHaveAttribute(
    "data-status",
    "unknown",
  );
  await ctx.close();
});

test("acceptInvite helper joins an agency, then leaving works", async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const memberCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  const member = await memberCtx.newPage();
  await signUp(owner, {
    name: "Owner Two",
    email: uniqueEmail("owner2"),
    password,
  });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Giza Media" });
  const email = uniqueEmail("m2");
  const link = await inviteMember(owner, { agencyId, email, role: "admin" });
  await signUp(member, { name: "Member Two", email, password });
  await member.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(member, link);
  await expect(member.getByTestId("agency-name")).toHaveText("Giza Media");
  // Leaving the agency sends the member back to onboarding
  await member.goto(`/en/app/${agencyId}/team`);
  await member.getByTestId("leave-agency").click();
  await expect(member.getByTestId("confirm-member-dialog")).toContainText(
    "Leave this agency?",
  );
  await member.getByTestId("confirm-member-action").click();
  await member.waitForURL(/\/en\/app\/new-agency$/);
  await ownerCtx.close();
  await memberCtx.close();
});
