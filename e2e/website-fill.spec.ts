import { expect, test, type Page } from "@playwright/test";
import en from "../messages/en.json" with { type: "json" };
import ar from "../messages/ar.json" with { type: "json" };
import { answerFromWebsiteForTest, createAgency, factSourcesForTest, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";
const messages = { en, ar } as const;
const SITE = "http://127.0.0.1:3999";
const SHOTS = process.env.E2E_SHOTS;

const field = (page: Page, key: string) => page.getByTestId(`profile-field-${key}`);
const mark = (page: Page, key: string) => page.getByTestId(`profile-mark-${key}`);
const note = (page: Page) => page.getByTestId("website-fill");
const projectId = (page: Page) => /projects\/([0-9a-f-]{36})/.exec(page.url())![1]!;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

async function basics(page: Page, agencyId: string, locale: string, website: string) {
  await page.goto(`/${locale}/app/${agencyId}/projects/new`);
  await page.locator("#clientName").fill("Nile Foods");
  await page.locator("#projectCountry").selectOption("EG");
  await page.locator("#clientWebsite").fill(website);
  await page.getByTestId("setup-next").click();
  await page.waitForURL(/\/setup\?step=business$/);
}

for (const locale of ["en", "ar"] as const) {
  test(`the Business step is filled from the website in ${locale}`, async ({ page }) => {
    test.setTimeout(120_000);
    const f = messages[locale].projects.setup.fill;
    await signUp(page, { name: "Fill Owner", email: uniqueEmail("fill"), password, locale });
    await page.waitForURL(new RegExp(`/${locale}/app/new-agency$`));
    const agencyId = await createAgency(page, { name: "Fill Agency", locale });
    await basics(page, agencyId, locale, `${SITE}/`);

    // The person can type while the website is read, and what they typed stays.
    await expect(note(page)).toContainText(f.reading);
    await field(page, "industry").fill("Catering");
    await shot(page, `${locale}-reading`);
    expect(await answerFromWebsiteForTest(projectId(page))).toBe("ok");
    await expect(note(page)).toHaveAttribute("data-state", "ready");
    await expect(field(page, "company")).toHaveValue("FAKE-MODEL-OUTPUT company");
    await expect(mark(page, "company")).toHaveText(f.fromWebsite);
    await expect(field(page, "products")).toHaveValue("Weekly meal plans | 400 EGP\nOffice catering");
    await expect(field(page, "business_model")).toHaveValue("hybrid");
    await expect(mark(page, "business_model")).toHaveText(f.check);
    await expect(field(page, "industry")).toHaveValue("Catering");
    await expect(mark(page, "industry")).toHaveCount(0);
    await expect(field(page, "competitors")).toHaveValue("");
    await shot(page, `${locale}-ready`);

    // An answer the person changes is theirs; the rest keep saying where they came from.
    await field(page, "products").fill("Weekly meal plans");
    await expect(mark(page, "products")).toHaveCount(0);
    expect(factSourcesForTest(projectId(page))).toEqual({ country: "client_provided" });
    await page.getByTestId("setup-next").click();
    await page.waitForURL(/step=goals$/);
    expect(factSourcesForTest(projectId(page))).toMatchObject({
      company: "from_website",
      sub_industry: "from_website",
      business_model: "assumption",
      ideal_customers: "assumption",
      industry: "client_provided",
      products: "client_provided",
      competitors: "missing",
    });

    // Coming back shows the saved answers, and nothing is read again.
    await page.getByTestId("setup-back").click();
    await page.waitForURL(/step=business$/);
    await expect(field(page, "products")).toHaveValue("Weekly meal plans");
    await expect(mark(page, "company")).toHaveText(f.fromWebsite);
    await expect(note(page)).toHaveCount(0);
  });
}

test("a website that cannot be read leaves the step to the person, who can try again", async ({ page }) => {
  test.setTimeout(120_000);
  const m = messages.en;
  await signUp(page, { name: "Down Owner", email: uniqueEmail("filldown"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Down Agency" });
  await basics(page, agencyId, "en", `${SITE}/down`);
  await expect(note(page)).toContainText(m.knowledge.website.errors.unreachable);
  await field(page, "company").fill("Meals for offices");
  await shot(page, "en-unreadable");

  // Trying again at once says to wait, and keeps what was typed.
  await page.getByTestId("website-fill-retry").click();
  await expect(note(page)).toContainText(m.knowledge.website.wait);
  await expect(field(page, "company")).toHaveValue("Meals for offices");

  // Correcting the address in the first step reads the new one.
  await page.getByTestId("setup-back").click();
  await page.waitForURL(/step=basics$/);
  await page.locator("#clientWebsite").fill(`${SITE}/`);
  await page.getByTestId("setup-next").click();
  await page.waitForURL(/step=business$/);
  await expect(note(page)).toHaveAttribute("data-state", "reading");
  expect(await answerFromWebsiteForTest(projectId(page))).toBe("ok");
  await expect(field(page, "company")).toHaveValue("FAKE-MODEL-OUTPUT company");
});
