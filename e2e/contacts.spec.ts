import { expect, test } from "@playwright/test";
import { acceptInvite, createAgency, createClient, inviteMember, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

test("contacts in English and Arabic; a viewer sees the name but no email or phone", async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Contacts Owner", email: uniqueEmail("ctowner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Contacts Agency" });
  const clientUrl = await createClient(owner, agencyId, "Contact Client");

  await owner.getByTestId("client-tab-contacts").click();
  await expect(owner.getByTestId("contacts-empty")).toBeVisible();
  await owner.getByTestId("contact-add").click();
  await owner.locator("#contactName").fill("Mona Adel");
  await owner.locator("#contactRole").fill("Marketing lead");
  await owner.locator("#contactLanguage").selectOption("en");
  await owner.locator("#contactEmail").fill("mona@example.com");
  // A local number is refused, with what to type instead.
  await owner.locator("#contactPhone").fill("0100 123 4567");
  await owner.getByTestId("contact-save").click();
  await expect(owner.getByTestId("contact-error")).toHaveText("Start with the country code, for example +20");
  await owner.locator("#contactPhone").fill("+20 100 123 4567");
  await owner.getByTestId("contact-save").click();
  await expect(owner.getByTestId("contact-item")).toContainText("Mona Adel");
  await expect(owner.getByTestId("contact-phone")).toHaveText("+201001234567");

  // A second contact, added on the Arabic page with Arabic digits.
  const contactsUrl = `${clientUrl}?tab=contacts`;
  await owner.goto(contactsUrl.replace("/en/", "/ar/"));
  await expect(owner.locator("html")).toHaveAttribute("dir", "rtl");
  await owner.getByTestId("contact-add").click();
  await owner.locator("#contactName").fill("أحمد سمير");
  await expect(owner.locator("#contactLanguage")).toHaveValue("ar");
  await owner.locator("#contactPhone").fill("٠٠٢٠١٠٠٧٦٥٤٣٢١");
  await owner.getByTestId("contact-save").click();
  await expect(owner.getByTestId("contact-item")).toHaveCount(2);
  await expect(owner.getByTestId("contact-item").nth(1)).toContainText("أحمد سمير");
  await expect(owner.getByTestId("contact-item").nth(1)).toContainText("+201007654321");

  // Edit and delete.
  await owner.goto(contactsUrl);
  await owner.getByTestId("contact-item").nth(1).getByTestId("contact-edit").click();
  await owner.locator("#contactName").fill("Ahmed Samir");
  await owner.getByTestId("contact-save").click();
  await expect(owner.getByTestId("contact-item").nth(1)).toContainText("Ahmed Samir");
  await owner.getByTestId("contact-item").nth(1).getByTestId("contact-delete").click();
  await owner.getByTestId("contact-delete-confirm").click();
  await expect(owner.getByTestId("contact-item")).toHaveCount(1);

  // The internal review switch is stored.
  await owner.getByTestId("internal-review").click();
  await expect(owner.getByTestId("internal-review")).toBeEnabled();
  await owner.reload();
  await expect(owner.getByTestId("internal-review")).toBeChecked();

  // The time zone is saved in the settings.
  await owner.goto(`/en/app/${agencyId}/settings`);
  await owner.locator("#settingsTimeZone").selectOption("Africa/Cairo");
  await owner.getByTestId("agency-save").click();
  await expect(owner.getByTestId("agency-saved")).toBeVisible();
  await owner.reload();
  await expect(owner.locator("#settingsTimeZone")).toHaveValue("Africa/Cairo");

  // A viewer assigned to the client reads the name, not the email or phone.
  const viewerEmail = uniqueEmail("ctviewer");
  const link = await inviteMember(owner, { agencyId, email: viewerEmail, role: "viewer" });
  await signUp(viewer, { name: "Vera Viewer", email: viewerEmail, password });
  await viewer.waitForURL(/\/app\/new-agency$/);
  await acceptInvite(viewer, link);
  await owner.goto(clientUrl);
  await owner.getByTestId("assign-open").click();
  await owner.getByRole("checkbox", { name: "Vera Viewer" }).click();
  await owner.getByTestId("assign-submit").click();
  await expect(owner.getByTestId("client-members")).toContainText("Vera Viewer");

  await viewer.goto(contactsUrl);
  await expect(viewer.getByTestId("contact-item")).toContainText("Mona Adel");
  await expect(viewer.getByTestId("contact-email")).toHaveCount(0);
  await expect(viewer.getByTestId("contact-phone")).toHaveCount(0);
  await expect(viewer.getByTestId("contact-add")).toHaveCount(0);
  await expect(viewer.getByTestId("contact-edit")).toHaveCount(0);
  await expect(viewer.getByTestId("internal-review")).toHaveCount(0);
});
