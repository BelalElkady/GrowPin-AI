import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import JSZip from "jszip";
import { calendarPostDatesForTest, changeCalendarForTest, createAgency, createClient, runLocalJob, signUp, uniqueEmail } from "./helpers";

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

async function answerCalendar(page: Page, a: { channel: string; length: string; perWeek: number; language: string }) {
  await page.getByTestId(`cal-channel-${a.channel}`).click();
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
    await answerCalendar(page, { channel: "instagram", length: "2w", perWeek: 2, language: "both" });
    await page.getByTestId("cal-audience").fill("Young families in Cairo.");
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

    // It passed its check, so its posts are drafts on the Content board without anybody asking.
    const auto = calendarPostDatesForTest(runId);
    expect(auto).toHaveLength(4);
    await expect(page.getByTestId("calendar-add-open")).toHaveCount(0);
    await expect(page.getByTestId("calendar-on-board")).toContainText(language === "ar" ? "كل منشورات هذا التقويم" : "Every post of this calendar");
    await page.getByTestId("calendar-on-board").getByRole("link").click();
    await expect(page).toHaveURL(/\/en\/app\/.*tab=content/);
    for (const date of new Set(auto)) {
      await page.goto(`/en/app/${agencyId}/content?view=list&month=${date.slice(0, 7)}`);
      await expect(page.getByTestId(`agenda-${date}`).getByTestId("post-card")).toHaveCount(auto.filter((d) => d === date).length);
    }

    // The calendar is written again, and this time nobody sent it: a person chooses. All are chosen to
    // start with; the last is left.
    changeCalendarForTest(runId, "rewritten");
    await page.goto(`${runUrl}/report`);
    await page.getByTestId("calendar-add-open").click();
    const dialog = page.getByTestId("calendar-add");
    await expect(dialog).toHaveAttribute("dir", language === "ar" ? "rtl" : "ltr");
    const rows = dialog.getByTestId("calendar-add-post");
    await expect(rows).toHaveCount(4);
    for (const row of await rows.all()) await expect(row.getByRole("checkbox")).toBeChecked();
    // On a short narrow screen the whole dialog stays on the screen (it scrolls), and in Arabic a
    // topic in Latin letters still lines up with its date.
    await page.setViewportSize({ width: 500, height: 380 });
    await expect.poll(async () => (await dialog.boundingBox())!.y).toBeGreaterThanOrEqual(0);
    // Where the letters are drawn, not the box around them, and both read at the same moment.
    const gap = await rows.first().evaluate((row, rtl) => {
      const edge = (testId: string) => {
        const text = document.createTreeWalker(row.querySelector(`[data-testid="${testId}"]`)!, NodeFilter.SHOW_TEXT);
        const range = document.createRange();
        const boxes: DOMRect[] = [];
        while (text.nextNode()) {
          range.selectNodeContents(text.currentNode);
          boxes.push(...range.getClientRects());
        }
        return rtl ? Math.max(...boxes.map((b) => b.right)) : Math.min(...boxes.map((b) => b.left));
      };
      return Math.abs(edge("calendar-add-topic") - edge("calendar-add-date"));
    }, language === "ar");
    expect(gap).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1280, height: 720 });
    await rows.nth(3).getByRole("checkbox").uncheck();
    const dates = await rows.evaluateAll((els) => els.slice(0, 3).map((el) => el.getAttribute("data-date")!));
    await dialog.getByTestId("calendar-add-submit").click();
    await expect(dialog).toHaveCount(0);

    // Reopened, the three are marked and cannot be added again; the fourth still can.
    await page.getByTestId("calendar-add-open").click();
    for (const i of [0, 1, 2]) {
      await expect(rows.nth(i).getByRole("checkbox")).toBeDisabled();
      await expect(rows.nth(i)).toContainText(language === "ar" ? "أُضيف" : "Added");
    }
    await expect(rows.nth(3).getByRole("checkbox")).toBeEnabled();
    await expect(rows.nth(3).getByRole("checkbox")).toBeChecked();
    await page.keyboard.press("Escape");

    // They are on the content page, in the month of their date, beside the earlier calendar's.
    for (const date of new Set(dates)) {
      await page.goto(`/en/app/${agencyId}/content?view=list&month=${date.slice(0, 7)}`);
      const day = page.getByTestId(`agenda-${date}`);
      await expect(day.getByTestId("post-card")).toHaveCount([...auto, ...dates].filter((d) => d === date).length);
      await expect(day.getByTestId("post-card").first()).toContainText("FAKE-MODEL-OUTPUT post idea");
    }
    await page.goto(`${runUrl}/report`);

    // The calendar is written again while the dialog is open: what is shown is no longer what the run
    // holds, so nothing is added until the page is read again.
    await page.getByTestId("calendar-add-open").click();
    await expect(dialog.getByTestId("calendar-add-earlier")).toContainText(language === "ar" ? "4 منشورات" : "4 posts from the earlier run stay");
    changeCalendarForTest(runId, "rewritten");
    await dialog.getByTestId("calendar-add-submit").click();
    await expect(dialog.getByTestId("calendar-add-error")).toContainText(language === "ar" ? "كُتب هذا التقويم من جديد" : "written again");
    await expect(dialog.getByTestId("calendar-add-submit")).toHaveCount(0);
    await Promise.all([page.waitForEvent("load"), dialog.getByTestId("calendar-add-reload").click()]);
    await page.getByTestId("calendar-add-open").click();
    await expect(dialog.getByTestId("calendar-add-earlier")).toContainText(language === "ar" ? "7 منشورات" : "7 posts from the earlier run stay");
    for (const row of await rows.all()) await expect(row.getByRole("checkbox")).toBeEnabled();
    await page.keyboard.press("Escape");

    // The posts download from the report itself, and the spreadsheet needs no brand kit.
    const downloads = page.getByTestId("report-download");
    const [fromReport] = await Promise.all([page.waitForEvent("download"), downloads.getByTestId("download-xlsx").click()]);
    expect(fromReport.suggestedFilename()).toBe("Nile Dental-content_calendar-v1.xlsx");
    await expect(downloads.getByTestId("download-docx")).toHaveCount(0);

    // The same posts as a calendar file: one all-day event for each, named like the spreadsheet.
    const posts = await page.getByTestId("report-post").count();
    const [calendarFile] = await Promise.all([page.waitForEvent("download"), downloads.getByTestId("download-ics").click()]);
    expect(calendarFile.suggestedFilename()).toBe("Nile Dental-content_calendar-v1.ics");
    const ics = fs.readFileSync(await calendarFile.path(), "utf8").replace(/\r\n /g, "");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(posts);
    expect(ics).toContain("SUMMARY:Instagram: ");

    await page.goto(`${runUrl}/report/share`);
    await expect(page.getByTestId("share-needs-brand")).toBeVisible();
    await expect(page.getByTestId("download-pptx")).toHaveCount(0);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-xlsx").click()]);
    expect(download.suggestedFilename()).toBe("Nile Dental-content_calendar-v1.xlsx");
    const book = await workbook(await download.path());
    expect(book.sheets).toBe(3);
    // The posts tab: the planning columns and Instagram's parts, the post's copy, and a
    // right-to-left view for Arabic.
    const header = /<row r="1"[\s\S]*?<\/row>/.exec(book.posts)![0];
    expect(header.match(/<c r="[A-Z]+1"/g)).toHaveLength(18);
    expect(book.strings).toContain("FAKE-MODEL-OUTPUT caption for the channel.");
    expect(book.strings).not.toContain("Caption – LinkedIn");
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
    await expect(visitor.getByTestId("report-post").first()).toContainText("FAKE-MODEL-OUTPUT caption for the channel.");
    await expect(visitor.getByTestId("report-download")).toHaveCount(0);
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
  await answerCalendar(page, { channel: "linkedin", length: "2w", perWeek: 2, language: "en" });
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
  await expect(post).toContainText("FAKE-MODEL-OUTPUT caption for the channel.");
  // Nothing that was not chosen: no other channel's caption, no Arabic, no image prompt.
  await expect(post).not.toContainText("A site that looks nice");
  await expect(post.locator('[lang="ar"]')).toHaveCount(0);
  await expect(post).not.toContainText("AI image prompt");

  // Posts that were not quality-checked are added only with the same confirmation.
  await page.getByTestId("calendar-add-open").click();
  const dialog = page.getByTestId("calendar-add");
  await expect(dialog.getByTestId("calendar-add-warning")).toContainText("not quality-checked");
  await expect(dialog.getByTestId("calendar-add-submit")).toBeDisabled();
  await dialog.getByTestId("calendar-add-override").check();
  await dialog.getByTestId("calendar-add-submit").click();
  await expect(dialog).toHaveCount(0);

  await page.goto(`${runUrl}/report/share`);
  await expect(page.getByTestId("download-xlsx")).toBeDisabled();
  await page.getByTestId("download-override").check();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("download-xlsx").click()]);
  const book = await workbook(await download.path());
  // Seven columns every calendar has, and the five parts this one asked for.
  expect(/<row r="1"[\s\S]*?<\/row>/.exec(book.posts)![0].match(/<c r="[A-Z]+1"/g)).toHaveLength(12);

  // A calendar from before channels mixes platforms, which a post cannot: nothing offers to add it.
  changeCalendarForTest(runUrl.split("/").pop()!, "mixed");
  await page.goto(`${runUrl}/report`);
  await expect(page.getByTestId("report-post")).toHaveCount(4);
  await expect(page.getByTestId("report-download")).toBeVisible();
  await expect(page.getByTestId("calendar-add-open")).toHaveCount(0);
});


test("a blog calendar writes articles and downloads them as a Word document", async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await signUp(page, { name: "Blog Calendar", email: uniqueEmail("blogcal"), password });
  await page.waitForURL(/\/en\/app\/new-agency$/);
  const agencyId = await createAgency(page, { name: "Blog Agency" });
  const clientUrl = await createClient(page, agencyId, "Delta Clinic");
  await page.goto(clientUrl);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-content_calendar").click();
  await page.getByTestId("cal-channel-blog").click();
  // A blog counts articles and has no designer notes.
  await expect(page.getByTestId("cal-designer_notes")).toHaveCount(0);
  await expect(page.getByTestId("cal-perweek-3")).toHaveCount(0);
  await page.getByTestId("cal-length-2w").click();
  await page.getByTestId("cal-perweek-1").click();
  await page.getByTestId("cal-articlelength-short").click();
  await page.getByTestId("cal-language-both").click();
  await expect(page.getByTestId("cal-both-cost")).toBeVisible();
  await expect(page.getByTestId("cal-count")).toHaveText("4 articles will be written.");
  await page.getByTestId("cal-language-en").click();
  await expect(page.getByTestId("cal-count")).toHaveText("2 articles will be written.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  const runUrl = page.url();
  expect(runLocalJob("run", runUrl.split("/").pop()!)).toBe("done");

  await page.goto(`${runUrl}/report`);
  const articles = page.getByTestId("report-article");
  await expect(articles).toHaveCount(2);
  await expect(articles.first()).toContainText("A marketing audit guide");
  await articles.first().locator("summary").click();
  await expect(articles.first().getByTestId("article-body")).toContainText("marketing audit 1");

  const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("report-download").getByTestId("download-docx").click()]);
  expect(download.suggestedFilename()).toBe("Delta Clinic-content_calendar-v1.docx");
  const zip = await JSZip.loadAsync(fs.readFileSync(await download.path()));
  const doc = await zip.file("word/document.xml")!.async("string");
  expect(doc).toContain('w:val="Heading2"');
  expect(doc).toContain("A marketing audit guide");

  // A blog's schedule can go into a calendar too, each article under its title.
  const [calendarFile] = await Promise.all([page.waitForEvent("download"), page.getByTestId("report-download").getByTestId("download-ics").click()]);
  expect(calendarFile.suggestedFilename()).toBe("Delta Clinic-content_calendar-v1.ics");
  const ics = fs.readFileSync(await calendarFile.path(), "utf8").replace(/\r\n /g, "");
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  expect(ics).toContain("SUMMARY:A marketing audit guide");
});
