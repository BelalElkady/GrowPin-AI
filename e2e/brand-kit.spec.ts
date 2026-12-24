import { expect, test } from "@playwright/test";
import { acceptInvite, assignForTest, createAgency, createClient, inviteMember, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";
// A 1x1 transparent PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

test("an owner saves the brand kit with a logo; a strategist only reads it", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  const strategist = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Brand Owner", email: uniqueEmail("brandowner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Brand Agency" });

  await owner.goto(`/en/app/${agencyId}/brand-kit`);
  await expect(owner.getByTestId("brand-unset")).toBeVisible();
  await owner.locator("#displayName").fill("Nile Studio");
  await owner.locator("#primaryColor").fill("#112233");
  await owner.locator("#contactLine").fill("hello@nile.test");
  await owner.locator("#footerText").fill("Thank you for working with us");
  await owner.getByTestId("logo-input-light").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
  await owner.getByTestId("brand-save").click();
  await expect(owner.getByTestId("brand-saved")).toBeVisible();

  await owner.reload();
  await expect(owner.getByTestId("brand-unset")).toHaveCount(0);
  await expect(owner.locator("#displayName")).toHaveValue("Nile Studio");
  const header = owner.getByTestId("brand-header");
  await expect(header).toContainText("Nile Studio");
  await expect(header.locator("img")).toHaveAttribute("src", /\/storage\/v1\/object\/public\/brand-logos\//);
  await expect(owner.getByTestId("brand-footer")).toContainText("hello@nile.test");
  // The logo is publicly readable (it appears on shared pages) and really is a PNG.
  const src = (await header.locator("img").getAttribute("src"))!;
  const res = await owner.request.get(src);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("image/png");

  // A file that is not an image is refused, whatever its name says.
  await owner.getByTestId("logo-input-dark").setInputFiles({ name: "evil.png", mimeType: "image/png", buffer: Buffer.from("<svg onload=alert(1)>") });
  await owner.getByTestId("brand-save").click();
  await expect(owner.getByTestId("brand-error")).toBeVisible();

  // Removing the light logo.
  await owner.reload();
  await owner.getByTestId("logo-remove-light").check();
  await owner.getByTestId("brand-save").click();
  await expect(owner.getByTestId("brand-saved")).toBeVisible();
  await owner.reload();
  await expect(owner.getByTestId("brand-header").locator("img")).toHaveCount(0);

  // A strategist sees the preview but no form.
  const email = uniqueEmail("brandstrat");
  const link = await inviteMember(owner, { agencyId, email, role: "strategist" });
  await signUp(strategist, { name: "Brand Strategist", email, password });
  await strategist.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(strategist, link);
  await strategist.goto(`/en/app/${agencyId}/brand-kit`);
  await expect(strategist.getByTestId("brand-readonly")).toBeVisible();
  await expect(strategist.getByTestId("brand-form")).toHaveCount(0);
  await expect(strategist.getByTestId("brand-header")).toContainText("Nile Studio");
});

test("a project starts from the agency's brand kit, follows it until it has its own, and keeps its own logo", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  const strategist = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Kit Owner", email: uniqueEmail("kitowner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Kit Agency" });
  const saveAgency = async (name: string, logo?: boolean) => {
    await owner.goto(`/en/app/${agencyId}/brand-kit`);
    await owner.locator("#displayName").fill(name);
    if (logo) await owner.getByTestId("logo-input-light").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: PNG });
    await owner.getByTestId("brand-save").click();
    await expect(owner.getByTestId("brand-saved")).toBeVisible();
  };
  await saveAgency("Nile Studio", true);
  const project = new URL(await createClient(owner, agencyId, "Sahel Dental")).pathname;
  const other = new URL(await createClient(owner, agencyId, "Nakhla")).pathname;

  // A strategist of the project may change its kit, though not the agency's.
  const email = uniqueEmail("kitstrat");
  const link = await inviteMember(owner, { agencyId, email, role: "strategist" });
  await signUp(strategist, { name: "Kit Strategist", email, password });
  await strategist.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(strategist, link);
  assignForTest(project.split("/").pop()!, email);
  await strategist.goto(`${project}?tab=profile`);
  await expect(strategist.getByTestId("project-brand-source")).toContainText("agency's brand kit");
  await expect(strategist.locator("#displayName")).toHaveValue("Nile Studio");
  await expect(strategist.getByTestId("brand-reset")).toHaveCount(0);
  await strategist.locator("#displayName").fill("Sahel by Nile");
  await strategist.getByTestId("brand-save").click();
  await expect(strategist.getByTestId("brand-saved")).toBeVisible();
  await strategist.reload();
  await expect(strategist.getByTestId("project-brand-source")).toContainText("its own brand kit");
  await expect(strategist.locator("#displayName")).toHaveValue("Sahel by Nile");
  const logo = (await strategist.getByTestId("brand-header").locator("img").getAttribute("src"))!;
  expect(logo).toContain(`/brand-logos/${project.split("/").pop()}/`);

  // The agency's kit changes: the other project follows, this one does not and its logo still opens.
  await saveAgency("Nile Studio Two", true);
  await owner.goto(`${other}?tab=profile`);
  await expect(owner.locator("#displayName")).toHaveValue("Nile Studio Two");
  await owner.goto(`${project}?tab=profile`);
  await expect(owner.locator("#displayName")).toHaveValue("Sahel by Nile");
  expect((await owner.request.get(logo)).status()).toBe(200);

  // Back to the agency's kit: asked first, and the form shows it at once, unsaved typing gone.
  await owner.locator("#footerText").fill("Never saved");
  await owner.getByTestId("brand-reset").click();
  await owner.getByTestId("brand-reset-confirm").click();
  await expect(owner.locator("#displayName")).toHaveValue("Nile Studio Two");
  await expect(owner.locator("#footerText")).toHaveValue("");
  await expect(owner.getByTestId("brand-reset")).toHaveCount(0);
  await expect(owner.getByTestId("project-brand-source")).toContainText("agency's brand kit");
});

test("the Arabic brand kit page renders right to left", async ({ page }) => {
  await signUp(page, { name: "Ar Brand", email: uniqueEmail("arbrand"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Ar Brand Agency" });
  await page.goto(`/ar/app/${agencyId}/brand-kit`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByTestId("brand-form")).toBeVisible();
});

test("the brand kit form shows a live preview, quick colours, a clear colour check and the chosen logo", async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, { name: "Live Brand", email: uniqueEmail("livebrand"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Live Agency" });
  await page.goto(`/en/app/${agencyId}/brand-kit`);

  // The preview follows what is typed, before anything is saved.
  await page.locator("#displayName").fill("Delta Studio");
  await expect(page.getByTestId("brand-header")).toContainText("Delta Studio");
  await page.locator("#footerText").fill("Made in Cairo");
  await expect(page.getByTestId("brand-footer")).toContainText("Made in Cairo");

  // A quick colour sets the field and the preview's colour.
  await page.getByTestId("preset-primary-1d4ed8").click();
  await expect(page.locator("#primaryColor")).toHaveValue("#1d4ed8");
  await expect(page.getByTestId("brand-header")).toHaveCSS("border-bottom-color", "rgb(29, 78, 216)");

  // Something that is not a colour is called out, and fixing it clears the message.
  await page.locator("#primaryColor").fill("blue");
  await expect(page.getByTestId("color-error-primary")).toBeVisible();
  await page.locator("#primaryColor").fill("#0f766e");
  await expect(page.getByTestId("color-error-primary")).toHaveCount(0);
  await expect(page.getByTestId("brand-header")).toHaveCSS("border-bottom-color", "rgb(15, 118, 110)");

  // A chosen logo is named and appears in the preview straight away.
  await page.getByTestId("logo-input-light").setInputFiles({ name: "mark.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByTestId("logo-file-light")).toContainText("mark.png");
  await expect(page.getByTestId("brand-header").locator("img")).toHaveAttribute("src", /^blob:/);
});
