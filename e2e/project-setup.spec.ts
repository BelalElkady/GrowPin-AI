import { expect, test, type Page } from "@playwright/test";
import en from "../messages/en.json" with { type: "json" };
import ar from "../messages/ar.json" with { type: "json" };
import { acceptInvite, assignForTest, createAgency, inviteMember, runLocalJob, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";
const messages = { en, ar } as const;

const next = (page: Page) => page.getByTestId("setup-next").click();
const field = (page: Page, key: string) => page.getByTestId(`profile-field-${key}`);
const onStep = (page: Page, step: string) => expect(page.getByTestId("project-setup")).toHaveAttribute("data-step", step);

async function newProject(page: Page, agencyId: string, locale: string, name: string): Promise<string> {
  await page.goto(`/${locale}/app/${agencyId}/projects/new`);
  await page.locator("#clientName").fill(name);
  await page.locator("#projectCountry").selectOption("SA");
  // The scheme is added for the person.
  await page.locator("#clientWebsite").fill("niledental.example");
  await next(page);
  await page.waitForURL(/\/setup\?step=business$/);
  return new URL(page.url()).pathname.replace(/\/setup$/, "");
}

for (const locale of ["en", "ar"] as const) {
  test(`the guided setup from start to a first run in ${locale}`, async ({ page }) => {
    test.setTimeout(180_000);
    const m = messages[locale];
    await signUp(page, { name: "Setup Owner", email: uniqueEmail("setup"), password, locale });
    await page.waitForURL(new RegExp(`/${locale}/app/new-agency$`));
    const agencyId = await createAgency(page, { name: "Setup Agency", locale });
    const project = await newProject(page, agencyId, locale, "Nile Dental");

    // No jumping ahead: a later step opens the furthest one reached, and is not a link.
    await page.goto(`${project}/setup?step=review`);
    await onStep(page, "business");
    await expect(page.getByTestId("setup-step-team")).toHaveAttribute("data-open", "false");
    await expect(page.getByTestId("setup-step-team").getByRole("link")).toHaveCount(0);

    // Required answers stop the step, and say so on the field.
    await next(page);
    await expect(page.getByTestId("profile-error-company")).toHaveText(m.projects.setup.requiredField);
    // Said beside the button: a toast would cover it.
    await expect(page.getByTestId("setup-error")).toHaveText(m.projects.setup.fixFirst);
    await expect(page.getByTestId("profile-skip-company")).toHaveCount(0);
    await field(page, "company").fill("Nile Dental runs two clinics in Riyadh.");
    await field(page, "industry").fill("Dental care");
    await field(page, "business_model").selectOption("b2c");
    await field(page, "products").fill("Implants\nWhitening");
    await field(page, "ideal_customers").fill("Families in Riyadh");
    await page.getByTestId("profile-skip-competitors").click();
    await expect(field(page, "competitors")).toBeDisabled();
    await next(page);
    await page.waitForURL(/step=goals$/);

    // Leaving and coming back to the project opens the step that was left.
    await page.goto(`/${locale}/app/${agencyId}/projects`);
    await expect(page.getByTestId("client-table")).toContainText(m.clients.setupOpen);
    await page.goto(project);
    await page.waitForURL(/\/setup$/);
    await onStep(page, "goals");

    await field(page, "currency").selectOption("SAR");
    await expect(page.getByTestId("profile-currency-budget")).toHaveValue("SAR");
    await field(page, "objectives").fill("More implant bookings");
    await page.getByTestId("profile-measure-target").selectOption({ index: 1 });
    await field(page, "target").fill("120");
    await page.getByTestId("profile-skip-budget").click();
    await field(page, "plan_period").selectOption("3_months");
    await next(page);
    await page.waitForURL(/step=sources$/);

    // Back shows what was saved.
    await page.getByTestId("setup-back").click();
    await page.waitForURL(/step=goals$/);
    await expect(field(page, "target")).toHaveValue("120");
    await expect(field(page, "budget")).toBeDisabled();
    await next(page);
    await page.waitForURL(/step=sources$/);
    await next(page);

    await page.waitForURL(/step=accounts$/);
    await expect(page.getByTestId("client-systems-panel")).toBeVisible();
    await field(page, "social_profiles").fill("https://instagram.com/niledental");
    await next(page);

    // The team: at least one agent, and what the chosen ones can make.
    await page.waitForURL(/step=team$/);
    await next(page);
    await expect(page.getByText(m.projects.team.needOne)).toBeVisible();
    await page.getByTestId("team-agent-content_social").click();
    await expect(page.getByTestId("team-type-content_calendar")).toHaveAttribute("data-able", "true");
    await expect(page.getByTestId("team-type-paid_ads")).toHaveAttribute("data-able", "false");
    await next(page);

    // The brand kit: with none in the agency, the project gets its own.
    await page.waitForURL(/step=brand$/);
    await expect(page.locator("#displayName")).toHaveValue("Setup Agency");
    await page.locator("#primaryColor").fill("blue");
    await expect(page.getByTestId("setup-next")).toBeDisabled();
    await page.locator("#primaryColor").fill("#0f766e");
    await page.locator("#displayName").fill("Nile Studio");
    await expect(page.getByTestId("brand-header")).toContainText("Nile Studio");
    await next(page);

    await page.waitForURL(/step=review$/);
    await expect(page.getByTestId("review-brand")).toContainText("Nile Studio");
    await expect(page.getByTestId("review-ready")).toBeVisible();
    await expect(page.getByTestId("review-later")).toContainText(m.knowledge.fields.budget.label);
    await expect(page.getByTestId("review-later")).toContainText(m.knowledge.fields.competitors.label);
    await next(page);
    await expect(page.getByTestId("client-name")).toHaveText("Nile Dental");
    expect(new URL(page.url()).pathname).toBe(project);
    await expect(page.getByTestId("client-website").getByRole("link")).toHaveAttribute("href", "https://niledental.example");

    // The setup is behind: its address opens the project.
    await page.goto(`${project}/setup?step=goals`);
    await expect(page.getByTestId("client-name")).toBeVisible();

    // A deliverable the team cannot make says who is missing; adding everyone makes it available.
    await page.getByTestId("run-open").click();
    await expect(page.getByTestId("run-type-needs-paid_ads")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("team-select-all").click();
    await page.getByTestId("team-save").click();
    await expect(page.getByText(m.projects.team.saved)).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("team-agent-paid_media")).toHaveAttribute("data-state", "checked");
    await page.getByTestId("run-open").click();
    await page.getByTestId("run-type-option-lead_gen_90").click();
    await page.locator("#runBrief").fill("Grow bookings.");
    await page.getByTestId("run-start-submit").click();
    await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
    expect(runLocalJob("run", page.url().split("/").pop()!)).toBe("done");
  });
}

test("a run waits for the setup, viewers see a note, and old addresses still open", async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();
  await signUp(owner, { name: "Open Owner", email: uniqueEmail("openowner"), password });
  await owner.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(owner, { name: "Open Agency" });
  const project = await newProject(owner, agencyId, "en", "Half Done");

  // There is no way to start a run from the setup, and the old address leads to it.
  await expect(owner.getByTestId("run-open")).toHaveCount(0);
  await owner.goto(`${project.replace("/projects/", "/clients/")}?tab=profile`);
  await owner.waitForURL(/\/projects\/[0-9a-f-]{36}\/setup$/);
  await owner.goto(`/en/app/${agencyId}/clients`);
  await owner.waitForURL(new RegExp(`/en/app/${agencyId}/projects$`));

  const email = uniqueEmail("openviewer");
  const link = await inviteMember(owner, { agencyId, email, role: "viewer" });
  await signUp(viewer, { name: "Open Viewer", email, password });
  await viewer.waitForURL(/\/en\/app\/new-agency$/);
  await acceptInvite(viewer, link);
  assignForTest(project.split("/").pop()!, email);
  await viewer.goto(project);
  await expect(viewer.getByTestId("setup-open")).toBeVisible();
  await viewer.goto(`${project}/setup`);
  await expect(viewer.getByTestId("setup-open")).toBeVisible();
});
