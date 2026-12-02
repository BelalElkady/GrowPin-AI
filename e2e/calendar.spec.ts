import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { createAgency, createClient, runLocalJob, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

// The parts of a downloaded spreadsheet. (The Excel library cannot be loaded inside a test file.)
async function workbook(path: string) {
  const zip = await JSZip.loadAsync(fs.readFileSync(path));
  const part = async (name: string) => (await zip.file(name)?.async("string")) ?? "";
  return {
    sheets: Object.keys(zip.files).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).length,
    posts: await part("xl/worksheets/sheet2.xml"),
    strings: await part("xl/sharedStrings.xml"),
  };
}

async function answerCalendar(page: Page, a: { platforms: string[]; length: string; perWeek: number; language: string }) {
  for (const p of a.platforms) await page.getByTestId(`cal-platform-${p}`).click();
  await page.getByTestId(`cal-length-${a.length}`).click();
  await page.getByTestId(`cal-perweek-${a.perWeek}`).click();
  await page.getByTestId(`cal-language-${a.language}`).click();
}

for (const language of ["en", "ar"] as const) {
  test(`a content calendar is written post by post, shown, shared and downloaded as a spreadsheet (${language})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
    await signUp(page, { name: "Calendar Owner", email: uniqueEmail("calendar"), password });
    await page.waitForURL(/\/en\/app\/new-agency$/);
    const agencyId = await createAgency(page, { name: "Calendar Agency" });
    const clientUrl = await createClient(page, agencyId, "Nile Dental");
    await page.goto(clientUrl);
    await page.getByTestId("run-open").click();
    await page.getByTestId("run-type-option-content_calendar").click();
    // A calendar cannot start until its questions are answered.
    await expect(page.getByTestId("run-start-submit")).toBeDisabled();
    await answerCalendar(page, { platforms: ["instagram_facebook", "linkedin"], length: "2w", perWeek: 2, language: "both" });
    await page.getByTestId("cal-designer_notes").click();
    await page.getByTestId("cal-image_prompts").click();
    await expect(page.getByTestId("cal-count")).toHaveText("4 posts will be written.");
    if (language === "ar") {
      await page.getByTestId("run-language").click();
      await page.getByTestId("run-language-option-ar").click();
    }
    await page.locator("#runBrief").fill("Plan the next three months.");
    await page.getByTestId("run-start-submit").click();
    await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
    const runUrl = page.url();
    const runId = runUrl.split("/").pop()!;
    expect(runLocalJob("run", runId)).toBe("done");

    // The run shows the writing as its own box.
    await page.reload();
    await expect(page.getByTestId("flow-node-calendar")).toHaveAttribute("data-status", "completed");
    await page.getByTestId("flow-node-calendar").click();
    await expect(page.getByTestId("flow-details")).toHaveAttribute("data-step", "calendar");

    // The report holds the whole post, each language in its own direction.
    await page.goto(`${runUrl}/report`);
    await expect(page.getByTestId("report-body")).toHaveAttribute("dir", language === "ar" ? "rtl" : "ltr");
    // An Arabic report is Arabic throughout, headings and labels included, in the English app too.
    await expect(page.getByTestId("report-posts").getByRole("heading").first()).toContainText(language === "ar" ? "المنشورات" : "Posts");
    await expect(page.getByTestId("report-evidence")).toContainText(language === "ar" ? "الأدلة" : "Evidence");
    const post = page.getByTestId("report-post").first();
    await expect(post).toContainText("FAKE-MODEL-OUTPUT post idea");
    await post.locator("summary").click();
    await expect(post.locator('[dir="rtl"][lang="ar"]').first()).toContainText("موقعك بيبيع");
    await expect(post.locator('[dir="ltr"][lang="en"]').first()).toContainText("Does your website sell");
    await expect(page.getByTestId("report-posts-mix")).toBeVisible();

    // The spreadsheet needs no brand kit.
    await page.getByTestId("report-posts-download").click();
    // The app around the report stays in the reader's language.
    await expect(page).toHaveURL(/\/en\/app\/.*\/report\/share/);
    await expect(page.getByTestId("share-needs-brand")).toBeVisible();
    await expect(page.getByTestId("download-pptx")).toHaveCount(0);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-xlsx").click()]);
    expect(download.suggestedFilename()).toBe("Nile Dental-content_calendar-v1.xlsx");
    const book = await workbook(await download.path());
    expect(book.sheets).toBe(3);
    // The posts tab: twenty headed columns, the post's copy, and a right-to-left view for Arabic.
    const header = /<row r="1"[\s\S]*?<\/row>/.exec(book.posts)![0];
    expect(header.match(/<c r="[A-Z]+1"/g)).toHaveLength(20);
    expect(book.strings).toContain("A site that looks nice is not a site that sells.");
    expect(/<sheetView[^>]*rightToLeft="1"/.test(book.posts)).toBe(language === "ar");
    expect(fs.statSync(await download.path()).size).toBeGreaterThan(5_000);

    // The client's page has every post open, so reading and printing it show the copy.
    await page.goto(`/en/app/${agencyId}/brand-kit`);
    await page.locator("#displayName").fill("Nile Studio");
    await page.getByTestId("brand-save").click();
    await expect(page.getByTestId("brand-saved")).toBeVisible();
    await page.goto(`${runUrl}/report/share`);
    await expect(page.getByTestId("download-pptx")).toBeVisible();
    await page.getByTestId("share-create").click();
    const url = await page.getByTestId("share-new-url").inputValue();
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(url);
    await expect(visitor.getByTestId("report-post").first()).toContainText("Your website is often the first touchpoint");
    await expect(visitor.getByTestId("report-posts-download")).toHaveCount(0);
  });
}

test("a small calendar writes only what was chosen, and without the quality check it needs a confirmation to leave", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await signUp(page, { name: "Small Calendar", email: uniqueEmail("smallcal"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Small Agency" });
  const clientUrl = await createClient(page, agencyId, "Delta Bakery");
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-content_calendar").click();
  await answerCalendar(page, { platforms: ["linkedin"], length: "2w", perWeek: 2, language: "en" });
  await page.getByTestId("cal-review").click();
  await expect(page.getByTestId("cal-no-review")).toBeVisible();
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runUrl = page.url();
  expect(runLocalJob("run", runUrl.split("/").pop()!)).toBe("done");

  // No Director, no check: the specialist, the posts and the assembled report.
  await page.reload();
  await expect(page.getByTestId("flow-node-calendar")).toHaveAttribute("data-status", "completed");
  await expect(page.getByTestId("flow-node-qa")).toHaveCount(0);
  await expect(page.getByTestId("flow-node-spec:creative")).toHaveCount(0);
  await expect(page.getByTestId("run-qa-verdict")).toHaveText("Not checked");

  await page.goto(`${runUrl}/report`);
  await expect(page.getByTestId("report-not-passed")).toContainText("not quality-checked");
  await expect(page.getByTestId("report-post")).toHaveCount(4);
  const post = page.getByTestId("report-post").first();
  await post.locator("summary").click();
  await expect(post).toContainText("Your website is often the first touchpoint");
  // Nothing that was not chosen: no Instagram caption, no Arabic, no image prompt.
  await expect(post).not.toContainText("A site that looks nice");
  await expect(post.locator('[lang="ar"]')).toHaveCount(0);
  await expect(post).not.toContainText("AI image prompt");

  await page.goto(`${runUrl}/report/share`);
  await expect(page.getByTestId("download-xlsx")).toBeDisabled();
  await page.getByTestId("download-override").check();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-xlsx").click()]);
  const book = await workbook(await download.path());
  // Seven columns every calendar has, and the five parts this one asked for.
  expect(/<row r="1"[\s\S]*?<\/row>/.exec(book.posts)![0].match(/<c r="[A-Z]+1"/g)).toHaveLength(12);
});

