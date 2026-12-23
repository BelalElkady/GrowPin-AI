import { expect, test } from "@playwright/test";
import en from "../messages/en.json" with { type: "json" };
import ar from "../messages/ar.json" with { type: "json" };
import {
  acceptInvite,
  createAgency,
  finishSetupForTest,
  inviteMember,
  signUp,
  uniqueEmail,
} from "./helpers";

const password = "Passw0rd!x";
const messages = { en, ar } as const;

for (const locale of ["en", "ar"] as const) {
  const m = messages[locale];

  test(`full journey in ${locale}`, async ({ browser }) => {
    test.setTimeout(180_000);
    const owner = await (await browser.newContext()).newPage();
    const member = await (await browser.newContext()).newPage();

    // Sign up and create the agency
    await signUp(owner, {
      name: "Sara Owner",
      email: uniqueEmail("owner"),
      password,
      locale,
    });
    await owner.waitForURL(new RegExp(`/${locale}/app/new-agency$`));
    const agencyId = await createAgency(owner, {
      name: "Nile Digital",
      locale,
    });
    await expect(owner.locator(`html[lang=${locale}]`)).toHaveCount(1);
    await expect(owner.getByTestId("agency-name")).toHaveText("Nile Digital");

    // Add a client
    await owner.goto(`/${locale}/app/${agencyId}/projects/new`);
    await expect(
      owner.getByRole("heading", { name: m.clients.newTitle }),
    ).toBeVisible();
    await owner.locator("#clientName").fill("Nile Dental");
    await owner.locator("#projectCountry").selectOption("EG");
    await owner.getByTestId("setup-next").click();
    await owner.waitForURL(/\/projects\/[0-9a-f-]{36}\/setup\?step=business$/);
    const clientUrl = owner.url().split("/setup")[0]!;
    finishSetupForTest(clientUrl.split("/").pop()!);
    await owner.goto(clientUrl);
    await expect(owner.getByTestId("client-name")).toHaveText("Nile Dental");

    // Invite a member, who signs up and accepts
    const memberEmail = uniqueEmail("member");
    const link = await inviteMember(owner, {
      agencyId,
      email: memberEmail,
      role: "strategist",
      locale,
    });
    await expect(
      owner.getByRole("heading", { name: m.team.title }),
    ).toBeVisible();
    await signUp(member, {
      name: "Mona Member",
      email: memberEmail,
      password,
      locale,
    });
    await member.waitForURL(new RegExp(`/${locale}/app/new-agency$`));
    await acceptInvite(member, link);

    // Before assignment the member sees no clients
    await member.goto(`/${locale}/app/${agencyId}/projects`);
    await expect(
      member.getByRole("heading", { name: m.clients.title }),
    ).toBeVisible();
    await expect(member.getByTestId("clients-empty")).toBeVisible();

    // The owner assigns the member to the client
    await owner.goto(clientUrl);
    await owner.getByTestId("assign-open").click();
    await owner.getByRole("checkbox", { name: /Mona Member/ }).click();
    await owner.getByTestId("assign-submit").click();
    await expect(owner.getByTestId("assign-dialog")).toBeHidden();
    await expect(owner.getByTestId("client-members")).toContainText(
      "Mona Member",
    );

    // Now the member sees the client
    await member.goto(`/${locale}/app/${agencyId}/projects`);
    await expect(member.getByTestId("client-table")).toContainText(
      "Nile Dental",
    );

    // The owner switches to the light theme
    await expect(owner.locator("html.dark")).toHaveCount(1);
    await owner.getByTestId("user-menu").click();
    await owner.getByTestId("theme-toggle").click();
    await expect(owner.locator("html.light")).toHaveCount(1);
  });
}
