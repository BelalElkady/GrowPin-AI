import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { calendarSkeleton, mergePosts, type CalendarPost } from "@/lib/reports/calendar";
import { cannedOutput } from "@/lib/ai/schemas";
import { buildCalendarWorkbook } from "@/lib/xlsx/calendar-workbook";
import { workbookLabels } from "@/lib/xlsx/labels";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

// The columns of the planning sheet the calendar follows, in its order.
const COLUMNS = [
  "Month", "Week", "Date", "Category", "Content Pillar", "Format", "Post Idea / Concept", "On-Screen Text (AR)", "On-Screen Text (EN)",
  "Caption – IG/FB (AR)", "Caption – IG/FB (EN)", "Caption – LinkedIn (AR)", "Caption – LinkedIn (EN)", "CTA", "Hashtags (AR)", "Hashtags (EN)",
  "Pinned Comment / Lead Capture (AR)", "Visual Direction (for Designer)", "AI Image Prompt (EN)", "Suggested Aspect Ratio",
];

const dates = ["2026-08-04", "2026-08-06", "2026-08-08", "2026-08-11", "2026-09-01"];
const slots = calendarSkeleton([{ agent: "content_social", data: { data: { calendar: dates.map((date, i) => ({ date, channel: "Instagram & Facebook + LinkedIn", format: "Reel", topic: `T${i}` })) } } }]);
const fake = (cannedOutput("calendar") as { posts: CalendarPost[] }).posts[0];
const items = mergePosts(slots, slots.map((s) => ({ ...fake, ref: s.ref, category: s.category, idea: `=Idea ${s.ref}`, pinned_comment_ar: "اكتب عايز في خلال 3-5 أيام" })));

async function open(language: "en" | "ar") {
  const bytes = await buildCalendarWorkbook({ language, title: "Nile Dental · Content calendar", narrative: "Three pillars.\n\n## Mix\n\n- **Mostly** education", items, labels: workbookLabels(language === "ar" ? ar : en) });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return book;
}

const rows = (sheet: ExcelJS.Worksheet) => {
  const out: string[] = [];
  sheet.eachRow((r) => out.push((r.values as unknown[]).slice(1).map((v) => String(v ?? "")).join(" | ")));
  return out.join("\n");
};

describe("content calendar spreadsheet", () => {
  it("has the planning sheet's three tabs and its twenty columns in order", async () => {
    const book = await open("en");
    expect(book.worksheets.map((s) => s.name)).toEqual(["Overview", "Content Calendar", "Summary"]);
    const sheet = book.getWorksheet("Content Calendar")!;
    expect((sheet.getRow(1).values as string[]).slice(1)).toEqual(COLUMNS);
    expect(sheet.rowCount).toBe(1 + items.length);
    const first = (sheet.getRow(2).values as unknown[]).slice(1);
    expect(first.slice(0, 2)).toEqual(["August 2026", 1]);
    expect((first[2] as Date).toISOString().slice(0, 10)).toBe("2026-08-04");
    expect(first[3]).toBe("Engagement & Education");
    // Text starting with "=" stays text; it is never read as a formula.
    expect(sheet.getRow(2).getCell(7).type).toBe(ExcelJS.ValueType.String);
    expect(sheet.autoFilter).toBeTruthy();
    expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
  });

  it("aligns Arabic columns to the right, right to left, and keeps figures in order", async () => {
    const sheet = (await open("en")).getWorksheet("Content Calendar")!;
    for (const col of [8, 10, 12, 15, 17])
      expect(sheet.getRow(2).getCell(col).alignment, COLUMNS[col - 1]).toMatchObject({ horizontal: "right", readingOrder: "rtl" });
    expect(sheet.getRow(2).getCell(11).alignment).toMatchObject({ horizontal: "left", readingOrder: "ltr" });
    expect(String(sheet.getRow(3).getCell(17).value)).toContain("‎3-5‎");
    expect(sheet.views[0].rightToLeft).toBeFalsy();
  });

  it("is a right-to-left workbook with Arabic headings for an Arabic report", async () => {
    const book = await open("ar");
    expect(book.worksheets.every((s) => s.views[0].rightToLeft === true)).toBe(true);
    const sheet = book.worksheets[1];
    expect(String(sheet.getRow(1).getCell(1).value)).toMatch(/[؀-ۿ]/);
    expect(sheet.getRow(1).cellCount).toBe(20);
  });

  it("sums the posts by month and category, and tells the story on the overview", async () => {
    const book = await open("en");
    const summary = rows(book.getWorksheet("Summary")!);
    expect(summary).toContain("August 2026 | 2 | 2 | 4");
    expect(summary).toContain("September 2026 | 1 | 0 | 1");
    expect(summary).toContain("Total | 3 | 2 | 5");
    const overview = rows(book.getWorksheet("Overview")!);
    for (const s of ["Nile Dental · Content calendar", "5 posts", "August 2026 – September 2026", "60%", "Three pillars.", "Mostly education"]) expect(overview, s).toContain(s);
    expect(overview).not.toContain("**");
  });
});

describe("spreadsheet of a smaller calendar", () => {
  it("has only the columns that were asked for, and names the one language", async () => {
    const small = slots.map((s) => ({ date: s.date, channel: "LinkedIn", format: "Post", topic: "Idea", category: s.category, pillar: "Tips", on_screen_en: "Hook", caption_linkedin_en: "Copy", hashtags_en: "#a", cta: "Book", pinned_comment_en: s.category === "lead_generation" ? "Comment YES" : "" }));
    const bytes = await buildCalendarWorkbook({ language: "en", title: "T", narrative: "", items: small, labels: workbookLabels(en) });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect((book.worksheets[1].getRow(1).values as string[]).slice(1)).toEqual([
      "Month", "Week", "Date", "Category", "Content Pillar", "Format", "Post Idea / Concept", "On-Screen Text (EN)", "Caption – LinkedIn (EN)", "CTA", "Hashtags (EN)", "Pinned Comment / Lead Capture (EN)",
    ]);
    const overview = rows(book.worksheets[0]);
    expect(overview).toContain("English");
    expect(overview).not.toContain("Bilingual");
  });
});

async function sheetOf(entries: Record<string, unknown>[]) {
  const bytes = await buildCalendarWorkbook({ language: "en", title: "T", narrative: "n", items: entries as never, labels: workbookLabels(en) });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  return book.getWorksheet("Content Calendar")!;
}
const planned = (patch: Record<string, unknown>) => ({ date: "2027-01-05", channel: "X", format: "Post", topic: "Idea", category: "engagement", ...patch });

describe("a calendar made for one channel", () => {
  it("shows only that channel's columns, named as the channel names them", async () => {
    const sheet = await sheetOf([planned({ channel: "TikTok", channel_key: "tiktok", on_screen_en: "Stop", script_en: "Scene 1\nScene 2", caption_en: "C", sound: "beat" })]);
    const header = (sheet.getRow(1).values as string[]).slice(1);
    for (const h of ["Date", "Format", "Hook (EN)", "Script (EN)", "Caption (EN)", "Sound"]) expect(header, h).toContain(h);
    expect(header.join()).not.toMatch(/LinkedIn|Hashtags|Image/);
    expect(rows(sheet)).toContain("1. Scene 1\n2. Scene 2");
  });

  it("numbers a thread's posts, one to a line, keeping numbers the writer gave", async () => {
    const sheet = await sheetOf([
      planned({ channel_key: "x", caption_en: "First\n\nSecond\n\nThird" }),
      planned({ date: "2027-01-07", channel_key: "x", caption_en: "1/ Own\n2/ numbers" }),
    ]);
    expect(rows(sheet)).toContain("1. First\n2. Second\n3. Third");
    expect(rows(sheet)).toContain("1/ Own\n2/ numbers");
    expect(rows(sheet)).not.toContain("1. 1/");
  });

  it("keeps a blog's featured-image prompt, after what a schedule reads first", async () => {
    const sheet = await sheetOf([planned({ channel: "Blog", channel_key: "blog", title_en: "A guide", slug_en: "a-guide", image_prompt: "PROMPT-TEXT" })]);
    expect((sheet.getRow(1).values as string[]).slice(1)).toEqual(["Date", "Title (EN)", "URL slug (EN)", "Featured-image prompt", "Category"]);
    expect(rows(sheet)).toContain("PROMPT-TEXT");
  });

  it("lists a blog's articles without their bodies", async () => {
    const sheet = await sheetOf([
      planned({ channel: "Blog", channel_key: "blog", title_en: "A guide", focus_keyword_en: "guide", meta_description_en: "Short.", slug_en: "a-guide", body_en: "THE-BODY" }),
    ]);
    expect((sheet.getRow(1).values as string[]).slice(1)).toEqual(["Date", "Title (EN)", "Focus keyword (EN)", "Meta description (EN)", "URL slug (EN)", "Category"]);
    expect(rows(sheet)).toContain("A guide");
    expect(rows(sheet)).not.toContain("THE-BODY");
  });
});
