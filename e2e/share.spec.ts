import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { extractPdfText } from "../src/lib/files/parse-pdf";
import { answerInputsForTest, createAgency, createClient, runLocalJob, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

// The words on a downloaded deck's slides.
async function deckText(path: string): Promise<string> {
  const zip = await JSZip.loadAsync(fs.readFileSync(path));
  const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  const xml = await Promise.all(slides.map((n) => zip.file(n)!.async("string")));
  return xml.flatMap((x) => [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1])).join(" ");
}

async function setup(page: Page, language: "en" | "ar" = "en") {
  await signUp(page, { name: "Share Owner", email: uniqueEmail("shareowner"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Share Agency" });
  const clientUrl = await createClient(page, agencyId, "Sahel Dental");
  answerInputsForTest(clientUrl.split("/").pop()!);
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-lead_gen_90").click();
  if (language === "ar") {
    await page.getByTestId("run-language").click();
    await page.getByTestId("run-language-option-ar").click();
  }
  await page.locator("#runBrief").fill("Share me.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runId = page.url().split("/").pop()!;
  expect(runLocalJob("run", runId)).toBe("done");
  return { agencyId, runId };
}

async function saveBrandKit(page: Page, agencyId: string) {
  await page.goto(`/en/app/${agencyId}/brand-kit`);
  await page.locator("#displayName").fill("Nile Studio");
  await page.locator("#contactLine").fill("hello@nile.test");
  await page.getByTestId("brand-save").click();
  await expect(page.getByTestId("brand-saved")).toBeVisible();
}

test("sharing needs a brand kit; a shared page shows the client view and can be revoked", async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = await (await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] })).newPage();
  const { agencyId, runId } = await setup(owner);
  const share = `/en/app/${agencyId}/runs/${runId}/report/share`;

  await owner.goto(share);
  await expect(owner.getByTestId("share-needs-brand")).toBeVisible();
  await saveBrandKit(owner, agencyId);

  // Edit a number first, so version 2 has an edited figure the client must not see marked.
  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report/edit`);
  await owner.getByTestId("edit-metric-value-0").fill("200");
  await owner.getByTestId("edit-save").click();
  await expect(owner.getByTestId("report-edited-note")).toBeVisible();

  await owner.goto(share);
  await expect(owner.getByTestId("share-version")).toHaveValue("2");
  await owner.getByTestId("share-expires").fill(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  await owner.getByTestId("share-create").click();
  const url = await owner.getByTestId("share-new-url").inputValue();
  expect(url).toMatch(/\/en\/r\/[0-9a-f]{64}$/);

  // Anyone with the link, signed out, sees the client view.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  const page = visitor.getByTestId("shared-report");
  await expect(page).toBeVisible();
  await expect(visitor.getByTestId("brand-header")).toContainText("Nile Studio");
  // No logo in this kit: an empty icon, not another product's.
  await expect(visitor.locator('link[rel="icon"]')).toHaveCount(1);
  await expect(visitor.locator('link[rel="apple-touch-icon"]')).toHaveCount(0);
  await expect(visitor.locator('link[rel="icon"]')).toHaveAttribute("href", "data:,");
  await expect(visitor.getByTestId("brand-footer")).toContainText("hello@nile.test");
  await expect(page).toContainText("Sahel Dental");
  await expect(page).toContainText("Target");
  await expect(page).toContainText("Needs data");
  await expect(page).toContainText("Estimate");
  await expect(page).toContainText("From your data");
  await expect(page).toContainText("200");
  await expect(visitor.getByTestId("shared-narrative")).toBeVisible();
  await expect(visitor.getByTestId("report-activity")).toHaveCount(10);
  await expect(visitor.getByTestId("report-activities-total")).toContainText("2,550");
  await expect(visitor.getByTestId("shared-limitations")).toBeVisible();
  await expect(visitor.getByTestId("shared-appendices")).toHaveCount(0);
  // Nothing internal, and no GrowPin branding.
  const text = (await page.innerText()).toLowerCase();
  for (const hidden of ["edited by agency", "qa findings", "qa:", "verdict", "quality check", "growpin"]) expect(text).not.toContain(hidden);
  expect(await visitor.title()).not.toContain("GrowPin");
  // The client can switch the page to dark; it is remembered, and the page starts light.
  await expect(page).toHaveAttribute("data-theme", "light");
  await visitor.getByTestId("shared-theme-toggle").click();
  await expect(page).toHaveAttribute("data-theme", "dark");
  const dark = (await page.evaluate((el) => getComputedStyle(el).backgroundColor, await page.elementHandle())).match(/\d+/g)!.map(Number);
  expect(dark[0] + dark[1] + dark[2]).toBeLessThan(150);
  expect(await visitor.evaluate(() => window.localStorage.getItem("gp-shared-theme"))).toBe("dark"); // remembered for the next visit
  await visitor.getByTestId("shared-theme-toggle").click();
  await expect(visitor.getByTestId("shared-report")).toHaveAttribute("data-theme", "light");
  // On paper the margins are white too (they take the colour of the page behind the report),
  // and every week of the timeline fits the width of an A4 page.
  await visitor.setViewportSize({ width: 718, height: 1000 });
  await visitor.emulateMedia({ media: "print" });
  expect(await visitor.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await visitor.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("light");
  expect(await visitor.getByTestId("roadmap-timeline").getByRole("group").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  await visitor.emulateMedia({ media: null });
  // On a phone the funnel is wide enough to read.
  await visitor.setViewportSize({ width: 375, height: 800 });
  const bar = await visitor.getByTestId("chart-funnel").first().locator("> div > div").first().boundingBox();
  expect(bar!.width).toBeGreaterThan(80);
  await visitor.setViewportSize({ width: 1280, height: 720 });
  // A light page whatever the app theme is.
  const bg = await page.evaluate((el) => getComputedStyle(el).backgroundColor, await page.elementHandle());
  const [r, g, b] = bg.match(/\d+/g)!.map(Number);
  expect(r + g + b).toBeGreaterThan(600);
  expect(await visitor.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
  expect(await visitor.locator('meta[name="referrer"]').getAttribute("content")).toBe("no-referrer");
  // The agency's own pages are not reachable from the link.
  await visitor.goto(`/en/app/${agencyId}/runs/${runId}/report`);
  await expect(visitor).not.toHaveURL(/\/report$/);

  // The agency sees the open, then revokes.
  await owner.goto(share);
  // One visit is one open, not one per page and metadata read.
  await expect(owner.getByTestId("share-link-opened")).toContainText("Opened 1 time");
  // The link can be copied from its row.
  const copy = owner.getByTestId("share-link-row").first().getByRole("button", { name: "Copy link" });
  await copy.click();
  await expect(owner.getByTestId("share-link-row").first().getByRole("button", { name: "Link copied" })).toBeVisible();
  expect(await owner.evaluate(() => navigator.clipboard.readText())).toBe(url);
  await owner.getByTestId("share-link-row").first().getByRole("button", { name: "Revoke" }).click();
  await expect(owner.getByTestId("share-link-row").first()).toHaveAttribute("data-status", "revoked");
  await visitor.goto(url);
  await expect(visitor.getByTestId("shared-unavailable")).toBeVisible();
  await visitor.goto(`/en/r/${"0".repeat(64)}`);
  await expect(visitor.getByTestId("shared-unavailable")).toBeVisible();
  await visitor.goto("/en/r/not-a-token");
  await expect(visitor.getByTestId("shared-unavailable")).toBeVisible();
});

test("the original version with appendices, and an Arabic shared page", async ({ browser }) => {
  test.setTimeout(150_000);
  const owner = await (await browser.newContext()).newPage();
  const { agencyId, runId } = await setup(owner);
  await saveBrandKit(owner, agencyId);
  await owner.goto(`/en/app/${agencyId}/runs/${runId}/report/share`);
  await owner.getByTestId("share-appendices").check();
  await owner.getByTestId("share-create").click();
  const url = await owner.getByTestId("share-new-url").inputValue();
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(url);
  await expect(visitor.getByTestId("shared-appendices")).toBeVisible();
  await visitor.goto(url.replace("/en/r/", "/ar/r/"));
  await expect(visitor.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(visitor.getByTestId("shared-report")).toContainText("Nile Studio");
});

for (const language of ["en", "ar"] as const) {
  test(`a PDF of the client view is made by the worker and downloaded (${language})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const owner = await (await browser.newContext({ acceptDownloads: true })).newPage();
    const { agencyId, runId } = await setup(owner, language);
    await saveBrandKit(owner, agencyId);
    await owner.goto(`/${language}/app/${agencyId}/runs/${runId}/report/share`);
    await owner.getByTestId("pdf-create").click();
    const row = owner.getByTestId("pdf-row").first();
    await expect(row).toHaveAttribute("data-status", /queued|running/);
    const exportId = (await row.getAttribute("data-export-id"))!;
    expect(runLocalJob("pdf", exportId)).toBe("ready");
    await owner.reload();
    await expect(owner.getByTestId("pdf-row").first()).toHaveAttribute("data-status", "ready");
    // The renderer's internal link is not listed as a share link.
    await expect(owner.getByTestId("share-link-row")).toHaveCount(0);

    const [download] = await Promise.all([owner.waitForEvent("download"), owner.getByTestId("pdf-download").click()]);
    const path = await download.path();
    const bytes = new Uint8Array(fs.readFileSync(path));
    expect(bytes.length).toBeGreaterThan(5_000);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe("%PDF-");
    const text = await extractPdfText(bytes);
    expect(text.ok).toBe(true);
    if (text.ok) {
      expect(text.text).toContain("Nile Studio");
      expect(text.text).toContain("FAKE-MODEL-OUTPUT narrative");
      if (language === "ar") expect(text.text).toMatch(/[؀-ۿ]/);
      for (const hidden of ["Edited by agency", "QA findings", "GrowPin"]) expect(text.text).not.toContain(hidden);
    }
  });
}

for (const language of ["en", "ar"] as const) {
  test(`the report downloads as a PowerPoint deck of the client view (${language})`, async ({ browser }) => {
    test.setTimeout(150_000);
    const owner = await (await browser.newContext({ acceptDownloads: true })).newPage();
    const { agencyId, runId } = await setup(owner, language);
    await saveBrandKit(owner, agencyId);
    await owner.goto(`/en/app/${agencyId}/runs/${runId}/report/share`);
    const [download] = await Promise.all([owner.waitForEvent("download"), owner.getByTestId("download-pptx").click()]);
    expect(download.suggestedFilename()).toBe("Sahel Dental-lead_gen_90-v1.pptx");
    const text = await deckText(await download.path());
    for (const shown of ["Sahel Dental", "Nile Studio", "FAKE-MODEL-OUTPUT narrative", "Lead funnel"]) expect(text).toContain(shown);
    for (const hidden of ["Edited by agency", "QA findings", "GrowPin"]) expect(text).not.toContain(hidden);
    if (language === "ar") expect(text).toMatch(/[؀-ۿ]/);
    await expect(owner.getByTestId("download-error")).toHaveCount(0);
  });
}
