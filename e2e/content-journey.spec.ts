import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { approvalLinkIdForTest, calendarPostDatesForTest, createAgency, createClient, runLocalJob, signUp, uniqueEmail } from "./helpers";

// From two finished calendars to "Posted", through the screens alone: the agency's in one browser, the
// client's on a phone that is signed in to nothing. The helpers only finish what a worker would (the
// runs, the copies of the designs). What each step refuses is covered by posts, post-files and
// approvals.

const password = "Passw0rd!x";
const mp4 = readFileSync("e2e/fixtures/sample.mp4");
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const DAY = "2027-01-04";

const TEXT = {
  en: {
    contact: "Mona",
    instagram: "Winter launch",
    blog: "Winter guide",
    note: "Please name the price.",
    fixed: "The winter menu, from 90 pounds.",
    changed: "Rewritten after the approval.",
    answered: "Mona (Nile Dental) answered: 1 approved, 1 needs changes.",
  },
  ar: {
    contact: "منى",
    instagram: "إطلاق الشتاء",
    blog: "دليل الشتاء",
    note: "اذكروا السعر من فضلكم.",
    fixed: "قائمة الشتاء تبدأ من 90 جنيهًا.",
    changed: "أُعيدت كتابته بعد الاعتماد.",
    answered: "وصل رد من منى (Nile Dental): اعتماد منشور واحد، وطلب تعديل منشور واحد.",
  },
} as const;

const status = (page: Page) => page.getByTestId("post-status");
const items = (page: Page) => page.getByTestId("approval-item");
const markPosted = (page: Page) => page.getByTestId("post-markPosted");

async function save(page: Page) {
  // The button is also disabled while the save is on its way, so wait for the server's answer first. Saves
  // go out one after another: a reload that took this answer for the next save's would cut that one off.
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/content/"));
  await page.getByTestId("post-save").click();
  await (await answered).finished();
  await expect(page.getByTestId("post-save")).toBeDisabled();
  await expect(page.getByTestId("post-save-first")).toHaveCount(0);
}

// Starts a calendar from the client's page and lets the local runner write it. Returns the run's page.
async function calendar(page: Page, clientPage: string, o: { channel: "instagram" | "blog"; language: "en" | "ar" }): Promise<string> {
  await page.goto(clientPage);
  await page.getByTestId("run-open").click();
  await page.getByTestId("run-type-option-content_calendar").click();
  await page.getByTestId(`cal-channel-${o.channel}`).click();
  await page.getByTestId("cal-length-2w").click();
  if (o.channel === "blog") {
    await page.getByTestId("cal-perweek-1").click();
    await page.getByTestId("cal-articlelength-short").click();
    // Without the quality check the run ends "not checked", never as a pass.
    await page.getByTestId("cal-review").click();
  } else {
    await page.getByTestId("cal-perweek-2").click();
  }
  await page.getByTestId(`cal-language-${o.language}`).click();
  await page.locator("#runBrief").fill("Plan the winter.");
  await page.getByTestId("run-start-submit").click();
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
  expect(runLocalJob("run", page.url().split("/").pop()!)).toBe("done");
  return page.url();
}

// Where a finished calendar's posts are drafts: one that passed its check is on the board by itself, any
// other is added by hand. Returns the date of the first.
async function draftDate(page: Page, runPage: string, o: { passed: boolean; count: number }): Promise<string> {
  await page.goto(`${runPage}/report`);
  if (o.passed) {
    await expect(page.getByTestId("calendar-add-open")).toHaveCount(0);
    await page.getByTestId("calendar-on-board").getByRole("link").click();
    await expect(page).toHaveURL(/tab=content/);
    const dates = calendarPostDatesForTest(runPage.split("/").pop()!);
    expect(dates).toHaveLength(o.count);
    return dates[0];
  }
  await page.getByTestId("calendar-add-open").click();
  const dialog = page.getByTestId("calendar-add");
  const rows = dialog.getByTestId("calendar-add-post");
  await expect(rows).toHaveCount(o.count);
  await expect(dialog.getByTestId("calendar-add-submit")).toBeDisabled();
  await dialog.getByTestId("calendar-add-override").check();
  const first = (await rows.first().getAttribute("data-date"))!;
  await dialog.getByTestId("calendar-add-submit").click();
  await expect(dialog).toHaveCount(0);
  return first;
}

// Opens the first of a channel's new drafts, names it and puts it on the day the client will be shown.
async function prepare(page: Page, content: string, o: { channel: string; date: string; topic: string }): Promise<string> {
  await page.goto(`${content}?view=list&channel=${o.channel}&month=${o.date.slice(0, 7)}`);
  await page.getByTestId(`agenda-${o.date}`).getByTestId("post-card").first().getByRole("link").click();
  await page.waitForURL(/\/content\/[0-9a-f-]{36}$/);
  await expect(status(page)).toHaveAttribute("data-status", "draft");
  await page.locator("#field-topic").fill(o.topic);
  await save(page);
  await page.locator("#scheduleDate").fill(DAY);
  // An earlier message may still be on screen, so the server's own answer is waited for.
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/content/"));
  await page.getByTestId("schedule-save").click();
  await (await answered).finished();
  await page.reload();
  await expect(page.locator("#scheduleDate")).toHaveValue(DAY);
  await expect(page.getByTestId("post-title")).toHaveText(o.topic);
  await expect(markPosted(page)).toHaveCount(0);
  return page.url();
}

// The address the dialog shows for the link it has just made.
async function sentAddress(page: Page): Promise<string> {
  await page.getByTestId("send-create").click();
  const url = await page.getByTestId("send-dialog").getByTestId("approval-link-url").inputValue();
  await page.getByTestId("send-done").click();
  return url;
}

// The worker's part: copies the designs, so that the client's page can show the posts.
const prepareLink = (url: string) => expect(runLocalJob("previews", approvalLinkIdForTest(url.split("/").pop()!))).toBe("ready");

for (const locale of ["en", "ar"] as const) {
  test(`from a finished calendar to posted, with the client's approval (${locale})`, async ({ browser }) => {
    test.setTimeout(300_000);
    const text = TEXT[locale];
    const team = await (await browser.newContext()).newPage();
    await signUp(team, { name: "Journey Owner", email: uniqueEmail("journey"), password, locale });
    await team.waitForURL(new RegExp(`/${locale}/app/new-agency$`));
    const agencyId = await createAgency(team, { name: "Journey Agency", locale });
    const clientPage = (await createClient(team, agencyId, "Nile Dental")).replace("/en/", `/${locale}/`);
    const content = `/${locale}/app/${agencyId}/content`;
    await team.goto(`/${locale}/app/${agencyId}/brand-kit`);
    await team.locator("#displayName").fill("Nile Studio");
    await team.getByTestId("brand-save").click();
    await expect(team.getByTestId("brand-saved")).toBeVisible();

    // An Instagram calendar that passed the quality check, and a blog calendar that was not checked.
    const instagramRun = await calendar(team, clientPage, { channel: "instagram", language: locale });
    const blogRun = await calendar(team, clientPage, { channel: "blog", language: locale });
    const instagramDate = await draftDate(team, instagramRun, { passed: true, count: 4 });
    const blogDate = await draftDate(team, blogRun, { passed: false, count: 2 });

    // Edited, and the designs attached.
    const blog = await prepare(team, content, { channel: "blog", date: blogDate, topic: text.blog });
    const instagram = await prepare(team, content, { channel: "instagram", date: instagramDate, topic: text.instagram });
    const design = await team.screenshot();
    for (const file of [
      { name: "design.png", mimeType: "image/png", buffer: design },
      { name: "clip.mp4", mimeType: "video/mp4", buffer: mp4 },
    ]) {
      await team.getByTestId("file-upload").setInputFiles(file);
      await expect(team.getByTestId("post-file").filter({ hasText: file.name })).toBeVisible();
    }

    // Both go to the client in one link, to a contact added on the way.
    await team.goto(`${content}?month=${DAY.slice(0, 7)}`);
    for (const topic of [text.instagram, text.blog])
      await team.getByTestId(`day-${DAY}`).getByTestId("post-card").filter({ hasText: topic }).getByTestId("post-select").click();
    await team.getByTestId("send-open").click();
    await team.locator("#contactName").fill(text.contact);
    await team.locator("#contactLanguage").selectOption(locale);
    await team.getByTestId("contact-save").click();
    await expect(team.getByTestId("send-post")).toHaveText([text.instagram, text.blog]);
    const link = await sentAddress(team);
    await team.goto(instagram);
    await expect(status(team)).toHaveAttribute("data-status", "with_client");
    await expect(markPosted(team)).toHaveCount(0);

    // The client, on a phone: changes to one, approval of the other.
    const client = await (await browser.newContext(PHONE)).newPage();
    await client.goto(link);
    await expect(client.locator("html")).toHaveAttribute("dir", locale === "ar" ? "rtl" : "ltr");
    await expect(client.getByTestId("approval-preparing")).toBeVisible();
    prepareLink(link);
    await expect(items(client)).toHaveCount(2);
    await expect(items(client).first()).toContainText(text.instagram);
    await expect(items(client).first().locator("img")).toBeVisible();
    const video = items(client).first().locator("video");
    await video.scrollIntoViewIfNeeded();
    await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.duration || 0)).toBeCloseTo(2, 1);
    await items(client).first().getByTestId("approval-changes").click();
    await client.getByTestId("approval-note").fill(text.note);
    await client.getByTestId("approval-note-send").click();
    await expect(items(client).first()).toHaveAttribute("data-decision", "changes");
    await items(client).nth(1).getByTestId("approval-approve").click();
    await expect(items(client).nth(1)).toHaveAttribute("data-decision", "approved");

    // The sender is told.
    await team.goto(`/${locale}/app/${agencyId}`);
    await team.getByTestId("bell").click();
    await expect(team.getByTestId("bell-menu").locator('[data-testid^="bell-item-"]').filter({ hasText: text.answered })).toHaveCount(1);

    // Fixed, sent again and approved.
    await team.goto(instagram);
    await expect(status(team)).toHaveAttribute("data-status", "changes_requested");
    await expect(team.getByTestId("post-version")).toContainText(text.note);
    await expect(markPosted(team)).toHaveCount(0);
    await team.locator(`#field-caption_${locale}`).fill(text.fixed);
    await save(team);
    await team.getByTestId("post-send").click();
    const again = await sentAddress(team);
    prepareLink(again);
    await client.goto(again);
    await expect(items(client)).toHaveCount(1);
    await expect(items(client)).toContainText(text.fixed);
    await items(client).getByTestId("approval-approve").click();
    await expect(items(client)).toHaveAttribute("data-decision", "approved");

    // Editing an approved post takes its approval away.
    await team.goto(blog);
    await expect(status(team)).toHaveAttribute("data-status", "approved");
    await expect(markPosted(team)).toBeVisible();
    await team.getByTestId("post-edit").click();
    await team.getByTestId("post-confirm").click();
    const body = team.locator(`#field-body_${locale}`);
    await body.fill(`${await body.inputValue()}\n\n${text.changed}`);
    await save(team);
    await expect(status(team)).toHaveAttribute("data-status", "draft");
    await expect(markPosted(team)).toHaveCount(0);

    // The approved one is published by hand and marked as posted.
    await team.goto(instagram);
    await expect(status(team)).toHaveAttribute("data-status", "approved");
    await markPosted(team).click();
    await expect(status(team)).toHaveAttribute("data-status", "posted");
    await team.reload();
    await expect(status(team)).toHaveAttribute("data-status", "posted");
  });
}
