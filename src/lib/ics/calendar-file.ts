// A content calendar as an iCalendar file (RFC 5545) that Google Calendar, Outlook and Apple
// Calendar import: one all-day event for each post on its date. Built only after the download is
// authorised, and it holds what the client's shared page holds, so it never links to the report.
import type { CalendarEntry } from "@/lib/reports/calendar";

const MAX_TEXT = 1000;
const LINE_OCTETS = 75;
// The parts that can stand as an event's main text, best first. Each has a `_ar` and an `_en` field.
const TEXT_PARTS = ["caption", "caption_social", "caption_linkedin", "script", "meta_description", "on_screen"] as const;

type Language = "ar" | "en";

export function escapeText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n|\r/g, "\\n");
}

// A line over 75 octets continues on the next line after one space. Characters are never split.
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let octets = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    if (octets + size > (out.length === 0 ? LINE_OCTETS : LINE_OCTETS - 1)) {
      out.push(current);
      current = "";
      octets = 0;
    }
    current += ch;
    octets += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

const field = (entry: CalendarEntry, name: string): string => {
  const v = (entry as Record<string, unknown>)[name];
  return typeof v === "string" ? v.trim() : "";
};

const other = (l: Language): Language => (l === "ar" ? "en" : "ar");

// The first written part in the report's language, else the same in the other language.
function mainText(entry: CalendarEntry, language: Language): string {
  for (const l of [language, other(language)])
    for (const part of TEXT_PARTS) {
      const v = field(entry, `${part}_${l}`);
      if (v) return v;
    }
  return "";
}

function cut(text: string): string {
  const chars = [...text];
  return chars.length > MAX_TEXT ? `${chars.slice(0, MAX_TEXT).join("")}…` : text;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");
const compactDate = (date: string) => date.replaceAll("-", "");
const dayAfter = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
};
const stamp = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

export function buildCalendarFile(input: {
  runId: string;
  language: Language;
  title: string;
  items: CalendarEntry[];
  // Labels for the two post categories; an unknown category is shown as it is.
  categories: Record<string, string>;
  now: Date;
}): string {
  const { runId, language, title, categories } = input;
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//GrowPin//Content Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(title)}`,
  ];
  const sorted = [...input.items].sort((a, b) => a.date.localeCompare(b.date));
  const onDate = new Map<string, number>();
  for (const entry of sorted) {
    const n = (onDate.get(entry.date) ?? 0) + 1;
    onDate.set(entry.date, n);
    const heading = field(entry, `title_${language}`) || field(entry, `title_${other(language)}`);
    const summary = heading || `${entry.channel}: ${entry.topic}`;
    const category = field(entry, "category");
    const about = [entry.format, category ? (categories[category] ?? category) : ""].filter(Boolean).join(" · ");
    const text = mainText(entry, language);
    const description = text ? `${about}\n\n${cut(text)}` : about;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${runId}-${entry.date}-${n}@growpin`,
      `DTSTAMP:${stamp(input.now)}`,
      `DTSTART;VALUE=DATE:${compactDate(entry.date)}`,
      `DTEND;VALUE=DATE:${dayAfter(entry.date)}`,
      `SUMMARY:${escapeText(summary)}`,
      `DESCRIPTION:${escapeText(description)}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}
