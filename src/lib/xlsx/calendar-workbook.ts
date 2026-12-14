// A content calendar as the planning spreadsheet agencies work from: an overview, one row per post
// with twenty columns, and a count by month and category. Cells hold plain values, never formulas.
import ExcelJS from "exceljs";
import { markNumbers } from "@/lib/i18n/numbers";
import { monthlyMix, weekOfMonth, type CalendarEntry } from "@/lib/reports/calendar";
import { entryParts, partPieces, type EntryPart } from "@/lib/reports/channels";
import { partLabel } from "@/lib/reports/part-labels";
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
  header: string;
  width: number;
  kind: Kind;
  value: (i: CalendarEntry) => string | number | Date;
  // A part of a post a smaller calendar may not have asked for: no column when no post has it.
  optional?: boolean;
};

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => String(values[key] ?? all));

const value = (i: CalendarEntry, field: string) => String((i as Record<string, unknown>)[field] ?? "");

const WIDTHS: Partial<Record<EntryPart["part"], number>> = { caption: 55, script: 60, title: 36, meta_description: 50, hashtags: 34, visual_direction: 55, image_prompt: 55 };

const OWN_NUMBER = /^\p{Nd}{1,2}\s*[/)]|^\p{Nd}{1,2}\.\s/u;

// A thread, a script or a snap story goes in one cell, numbered, one post, scene or snap to a line.
function numbered(channel: string, part: string, text: string): string {
  const list = partPieces(channel, part, text);
  if (list.length < 2) return text;
  return list.map((p, i) => (OWN_NUMBER.test(p) ? p : `${i + 1}. ${p}`)).join("\n");
}

// The columns of a calendar made for one channel: the planning columns, then the parts its posts
// have, named as the channel names them. A blog lists its articles; their bodies are the document.
function channelColumns(items: CalendarEntry[], L: WorkbookLabels, planning: Column[]): Column[] {
  const channel = items.find((i) => i.channel_key)!.channel_key!;
  // One entry holding every part any post has, so the columns come out in the channel's order.
  const filled: Record<string, unknown> = { channel_key: channel };
  for (const item of items) for (const p of entryParts(item)) filled[p.field] = "x";
  const blog = channel === "blog";
  const parts = entryParts(filled)
    // Of an article's notes only the featured-image prompt is of use beside the schedule.
    .filter((p) => p.part !== "body" && !(blog && !p.language && p.part !== "image_prompt"))
    .map((p): Column => ({
      header: `${partLabel(L, channel, p.part)}${p.language ? ` (${p.language.toUpperCase()})` : ""}`,
      width: WIDTHS[p.part] ?? 30,
      kind: p.language ?? (p.part === "image_prompt" || p.part === "aspect_ratio" ? "en" : "report"),
      value: (i) => numbered(channel, p.part, value(i, p.field)),
    }));
  const column = (header: string) => planning.find((c) => c.header === header)!;
  // A schedule reads title and keyword first, then what the search result shows.
  const rank = (c: Column) => ["title", "focus_keyword", "meta_description", "slug", "image_prompt"].findIndex((p) => c.header.startsWith(partLabel(L, channel, p)));
  if (blog) return [column(L.columns.date), ...parts.sort((a, b) => rank(a) - rank(b)), column(L.columns.category)];
  return [L.columns.month, L.columns.week, L.columns.date, L.columns.category, L.columns.pillar, L.columns.format, L.columns.idea].map(column).concat(parts);
}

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
    { header: L.columns.month, width: 16, kind: "report", value: (i) => monthName(i.date.slice(0, 7)) },
    { header: L.columns.week, width: 7, kind: "report", value: (i) => weekOfMonth(i.date) },
    { header: L.columns.date, width: 12, kind: "en", value: (i) => new Date(`${i.date}T00:00:00Z`) },
    { header: L.columns.category, width: 22, kind: "report", value: category },
    { header: L.columns.pillar, width: 24, kind: "report", value: (i) => i.pillar ?? "" },
    { header: L.columns.format, width: 26, kind: "report", value: (i) => i.format },
    { header: L.columns.idea, width: 36, kind: "report", value: (i) => i.topic },
    { optional: true, header: L.columns.onScreenAr, width: 30, kind: "ar", value: (i) => i.on_screen_ar ?? "" },
    { optional: true, header: L.columns.onScreenEn, width: 30, kind: "en", value: (i) => i.on_screen_en ?? "" },
    { optional: true, header: L.columns.socialAr, width: 55, kind: "ar", value: (i) => i.caption_social_ar ?? "" },
    { optional: true, header: L.columns.socialEn, width: 55, kind: "en", value: (i) => i.caption_social_en ?? "" },
    { optional: true, header: L.columns.linkedinAr, width: 60, kind: "ar", value: (i) => i.caption_linkedin_ar ?? "" },
    { optional: true, header: L.columns.linkedinEn, width: 60, kind: "en", value: (i) => i.caption_linkedin_en ?? "" },
    { optional: true, header: L.columns.cta, width: 30, kind: "report", value: (i) => i.cta ?? "" },
    { optional: true, header: L.columns.hashtagsAr, width: 34, kind: "ar", value: (i) => i.hashtags_ar ?? "" },
    { optional: true, header: L.columns.hashtagsEn, width: 34, kind: "en", value: (i) => i.hashtags_en ?? "" },
    { optional: true, header: L.columns.pinned, width: 40, kind: "ar", value: (i) => i.pinned_comment_ar ?? "" },
    { optional: true, header: L.columns.pinnedEn, width: 40, kind: "en", value: (i) => i.pinned_comment_en ?? "" },
    { optional: true, header: L.columns.visual, width: 55, kind: "report", value: (i) => i.visual_direction ?? "" },
    { optional: true, header: L.columns.prompt, width: 55, kind: "en", value: (i) => i.image_prompt ?? "" },
    { optional: true, header: L.columns.ratio, width: 22, kind: "en", value: (i) => i.aspect_ratio ?? "" },
  ];
  const columns = items.some((i) => i.channel_key)
    ? channelColumns(items, L, all)
    : all.filter((c) => !c.optional || items.some((i) => c.value(i) !== ""));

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
  const has = (l: "ar" | "en") => items.some((i) => entryParts(i).some((p) => p.language === l));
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
  columns.forEach((c, i) => head(calendar.getRow(1).getCell(i + 1), c.header, c.kind === "ar" ? "ar" : "report"));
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
