// A content calendar as the planning spreadsheet agencies work from: an overview, one row per post
// with twenty columns, and a count by month and category. Cells hold plain values, never formulas.
import ExcelJS from "exceljs";
import { markNumbers } from "@/lib/i18n/numbers";
import { monthlyMix, weekOfMonth, type CalendarEntry } from "@/lib/reports/calendar";
import { parseMarkdown } from "@/lib/reports/markdown";
import type { WorkbookLabels } from "./labels";

export type WorkbookInput = {
  language: "en" | "ar";
  title: string;
  narrative: string;
  items: CalendarEntry[];
  labels: WorkbookLabels;
};

const HEADER_FILL = "FF111827";
const BAND_FILL = "FFF3F4F6";
const RULE = { style: "thin" as const, color: { argb: "FFD1D5DB" } };
const BORDER = { top: RULE, bottom: RULE, left: RULE, right: RULE };

// What direction a column's text runs: a fixed language, or the report's.
type Kind = "ar" | "en" | "report";
type Column = {
  key: keyof WorkbookLabels["columns"];
  width: number;
  kind: Kind;
  value: (i: CalendarEntry) => string | number | Date;
  // A part of a post a smaller calendar may not have asked for: no column when no post has it.
  optional?: boolean;
};

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => String(values[key] ?? all));

export async function buildCalendarWorkbook(input: WorkbookInput): Promise<Uint8Array> {
  const { labels: L, language } = input;
  const rtl = language === "ar";
  const items = [...input.items].sort((a, b) => a.date.localeCompare(b.date));
  const monthName = (ym: string) =>
    new Intl.DateTimeFormat(rtl ? "ar-EG-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${ym}-01T00:00:00Z`),
    );
  const category = (i: CalendarEntry) => (i.category ? L.categories[i.category] : "");

  const all: Column[] = [
    { key: "month", width: 16, kind: "report", value: (i) => monthName(i.date.slice(0, 7)) },
    { key: "week", width: 7, kind: "report", value: (i) => weekOfMonth(i.date) },
    { key: "date", width: 12, kind: "en", value: (i) => new Date(`${i.date}T00:00:00Z`) },
    { key: "category", width: 22, kind: "report", value: category },
    { key: "pillar", width: 24, kind: "report", value: (i) => i.pillar ?? "" },
    { key: "format", width: 26, kind: "report", value: (i) => i.format },
    { key: "idea", width: 36, kind: "report", value: (i) => i.topic },
    { optional: true, key: "onScreenAr", width: 30, kind: "ar", value: (i) => i.on_screen_ar ?? "" },
    { optional: true, key: "onScreenEn", width: 30, kind: "en", value: (i) => i.on_screen_en ?? "" },
    { optional: true, key: "socialAr", width: 55, kind: "ar", value: (i) => i.caption_social_ar ?? "" },
    { optional: true, key: "socialEn", width: 55, kind: "en", value: (i) => i.caption_social_en ?? "" },
    { optional: true, key: "linkedinAr", width: 60, kind: "ar", value: (i) => i.caption_linkedin_ar ?? "" },
    { optional: true, key: "linkedinEn", width: 60, kind: "en", value: (i) => i.caption_linkedin_en ?? "" },
    { optional: true, key: "cta", width: 30, kind: "report", value: (i) => i.cta ?? "" },
    { optional: true, key: "hashtagsAr", width: 34, kind: "ar", value: (i) => i.hashtags_ar ?? "" },
    { optional: true, key: "hashtagsEn", width: 34, kind: "en", value: (i) => i.hashtags_en ?? "" },
    { optional: true, key: "pinned", width: 40, kind: "ar", value: (i) => i.pinned_comment_ar ?? "" },
    { optional: true, key: "pinnedEn", width: 40, kind: "en", value: (i) => i.pinned_comment_en ?? "" },
    { optional: true, key: "visual", width: 55, kind: "report", value: (i) => i.visual_direction ?? "" },
    { optional: true, key: "prompt", width: 55, kind: "en", value: (i) => i.image_prompt ?? "" },
    { optional: true, key: "ratio", width: 22, kind: "en", value: (i) => i.aspect_ratio ?? "" },
  ];
  const columns = all.filter((c) => !c.optional || items.some((i) => c.value(i) !== ""));

  const align = (kind: Kind): Partial<ExcelJS.Alignment> => {
    const right = kind === "ar" || (kind === "report" && rtl);
    return { vertical: "top", wrapText: true, horizontal: right ? "right" : "left", readingOrder: right ? "rtl" : "ltr" };
  };
  const text = (v: string, kind: Kind) => (kind === "ar" || (kind === "report" && rtl) ? markNumbers(v) : v);

  const book = new ExcelJS.Workbook();
  const sheet = (name: string, view: object = {}) => book.addWorksheet(name, { views: [{ rightToLeft: rtl, ...view } as ExcelJS.WorksheetView] });
  const head = (cell: ExcelJS.Cell, value: string, kind: Kind) => {
    cell.value = value;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
    cell.alignment = { ...align(kind), vertical: "middle" };
    cell.border = BORDER;
  };

  // Overview ----------------------------------------------------------------------
  const overview = sheet(L.sheets.overview);
  overview.columns = [{ width: 28 }, { width: 100 }];
  const line = (label: string, value = "", style: { bold?: boolean; size?: number; band?: boolean } = {}) => {
    const row = overview.addRow([text(label, "report"), text(value, "report")]);
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = align("report");
      if (style.bold || style.size) cell.font = { bold: style.bold, size: style.size };
      if (style.band) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: BAND_FILL } };
    });
    // A single value spans both columns.
    if (!value) overview.mergeCells(row.number, 1, row.number, 2);
    return row;
  };
  const months = monthlyMix(items);
  const channels = [...new Set(items.map((i) => i.channel))].join(", ");
  const period = !months.length
    ? ""
    : months.length === 1
      ? monthName(months[0].month)
      : fill(L.period, { from: monthName(months[0].month), to: monthName(months[months.length - 1].month) });
  line(input.title, "", { bold: true, size: 18 });
  const has = (l: "ar" | "en") => items.some((i) => i[`on_screen_${l}`] || i[`caption_social_${l}`] || i[`caption_linkedin_${l}`]);
  const languages = has("ar") && has("en") ? L.bilingual : has("ar") ? L.arabicOnly : has("en") ? L.englishOnly : "";
  line([period, fill(L.posts, { count: items.length }), channels, languages].filter(Boolean).join("  |  "));
  line("");
  line(L.mix, "", { bold: true, band: true });
  for (const key of ["engagement", "lead_generation"] as const) {
    const count = items.filter((i) => i.category === key).length;
    line(L.categories[key], fill(L.share, { count, percent: items.length ? Math.round((count / items.length) * 100) : 0 }));
  }
  if (months.length) line(L.cadence, fill(L.perMonth, { count: Math.round(items.length / months.length) }));
  const story = parseMarkdown(input.narrative);
  if (story.length) {
    line("");
    line(L.about, "", { bold: true, band: true });
    const plain = (s: string) => s.replace(/\*\*/g, "");
    for (const b of story) {
      if (b.type === "heading") line(plain(b.text), "", { bold: true });
      else if (b.type === "paragraph") line(plain(b.text));
      else if (b.type === "list") for (const item of b.items) line(`• ${plain(item)}`);
      else for (const r of [b.header, ...b.rows]) line(plain(r[0] ?? ""), plain(r.slice(1).join("  |  ")));
    }
  }

  // Posts ---------------------------------------------------------------------------
  const calendar = sheet(L.sheets.calendar, { state: "frozen", ySplit: 1, xSplit: 3 });
  calendar.columns = columns.map((c) => ({ width: c.width }));
  columns.forEach((c, i) => head(calendar.getRow(1).getCell(i + 1), L.columns[c.key], c.kind === "ar" ? "ar" : "report"));
  calendar.getRow(1).height = 32;
  items.forEach((item, r) => {
    const row = calendar.getRow(r + 2);
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const v = c.value(item);
      cell.value = typeof v === "string" ? text(v, c.kind) : v;
      if (v instanceof Date) cell.numFmt = "yyyy-mm-dd";
      cell.alignment = align(c.kind);
      cell.border = BORDER;
    });
  });
  calendar.autoFilter = { from: { row: 1, column: 1 }, to: { row: items.length + 1, column: columns.length } };

  // Counts ----------------------------------------------------------------------------
  const summary = sheet(L.sheets.summary);
  summary.columns = [{ width: 22 }, { width: 26 }, { width: 22 }, { width: 12 }];
  summary.addRow([L.countTitle]).font = { bold: true, size: 14 };
  summary.mergeCells(1, 1, 1, 4);
  summary.getCell(1, 1).alignment = align("report");
  summary.addRow([]);
  const header = summary.addRow([]);
  [L.month, L.categories.engagement, L.categories.lead_generation, L.total].forEach((v, i) => head(header.getCell(i + 1), v, "report"));
  const totals = months.reduce((a, m) => [a[0] + m.engagement, a[1] + m.leadGeneration, a[2] + m.total], [0, 0, 0]);
  for (const values of [...months.map((m) => [monthName(m.month), m.engagement, m.leadGeneration, m.total]), [L.total, ...totals]]) {
    const row = summary.addRow(values);
    row.eachCell((cell) => {
      cell.alignment = align("report");
      cell.border = BORDER;
    });
  }
  summary.lastRow!.font = { bold: true };

  return new Uint8Array(await book.xlsx.writeBuffer());
}
