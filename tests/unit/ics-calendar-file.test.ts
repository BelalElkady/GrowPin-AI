import { describe, expect, it } from "vitest";
import { buildCalendarFile, escapeText, foldLine } from "@/lib/ics/calendar-file";
import type { CalendarEntry } from "@/lib/reports/calendar";

const RUN = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2027-01-02T09:30:15Z");
const categories = { engagement: "Engagement", lead_generation: "Lead Generation" };
const unfold = (text: string) => text.replace(/\r\n /g, "");

const entry = (o: Record<string, unknown>) =>
  ({ date: "2027-01-04", channel: "Instagram", channel_key: "instagram", format: "Reel", topic: "Whitening offer", category: "engagement", ...o }) as CalendarEntry;

const build = (items: CalendarEntry[], language: "ar" | "en" = "en") =>
  buildCalendarFile({ runId: RUN, language, title: "Nile Dental · Content Calendar", items, categories, now: NOW });

const events = (text: string) => unfold(text).split("BEGIN:VEVENT\r\n").slice(1).map((e) => e.split("END:VEVENT")[0]);
const prop = (event: string, name: string) => {
  const line = event.split("\r\n").find((l) => l.startsWith(`${name}:`) || l.startsWith(`${name};`));
  return line?.slice(line.indexOf(":") + 1);
};
// Reads back what escapeText wrote.
const unescape = (s: string) => s.replace(/\\n/g, "\n").replace(/\\([,;\\])/g, "$1");

describe("escapeText", () => {
  it("escapes backslashes, semicolons, commas and new lines", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
});

describe("foldLine", () => {
  it("keeps every physical line within 75 octets and unfolds to the input", () => {
    const line = `DESCRIPTION:${"x".repeat(200)}`;
    const folded = foldLine(line);
    for (const l of folded.split("\r\n")) expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
    expect(unfold(folded)).toBe(line);
  });

  it("never splits an Arabic character", () => {
    const line = `DESCRIPTION:${"فيه فرق كبير ".repeat(20)}`;
    const folded = foldLine(line);
    for (const l of folded.split("\r\n")) {
      expect(Buffer.byteLength(l)).toBeLessThanOrEqual(75);
      expect(Buffer.from(l).toString()).not.toContain("�");
    }
    expect(unfold(folded)).toBe(line);
  });

  it("leaves a short line alone", () => {
    expect(foldLine("SUMMARY:Hi")).toBe("SUMMARY:Hi");
  });
});

describe("buildCalendarFile", () => {
  const items = [
    entry({ caption_en: "Smile, brighter; today", caption_ar: "ابتسامة أجمل" }),
    entry({ topic: "Second post", format: "Carousel", category: "lead_generation", caption_en: "Book now" }),
    entry({ date: "2027-01-06", topic: "Wednesday post", caption_en: "Midweek" }),
  ];

  it("is a well formed calendar with one event per entry", () => {
    const text = build(items);
    expect(text.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
    expect(text.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(text).toContain("VERSION:2.0\r\n");
    expect(text).toContain("PRODID:-//GrowPin//Content Calendar//EN\r\n");
    expect(text).toContain("METHOD:PUBLISH\r\n");
    expect(unfold(text)).toContain("X-WR-CALNAME:Nile Dental · Content Calendar\r\n");
  });

  it("gives each event a stable id built from the date and its place on that date", () => {
    const uids = events(build(items)).map((e) => prop(e, "UID"));
    expect(uids).toEqual([`${RUN}-2027-01-04-1@growpin`, `${RUN}-2027-01-04-2@growpin`, `${RUN}-2027-01-06-1@growpin`]);
  });

  it("numbers entries by date whatever order the report lists them in", () => {
    const uids = events(build([items[2], items[0], items[1]])).map((e) => prop(e, "UID"));
    expect(uids).toEqual([`${RUN}-2027-01-04-1@growpin`, `${RUN}-2027-01-04-2@growpin`, `${RUN}-2027-01-06-1@growpin`]);
  });

  it("makes all-day events that end the next day", () => {
    const [first] = events(build(items));
    expect(prop(first, "DTSTART;VALUE=DATE")).toBe("20270104");
    expect(prop(first, "DTEND;VALUE=DATE")).toBe("20270105");
    expect(prop(events(build([entry({ date: "2027-12-31" })]))[0], "DTEND;VALUE=DATE")).toBe("20280101");
    expect(prop(first, "DTSTAMP")).toBe("20270102T093015Z");
  });

  it("titles an event with the channel and the topic", () => {
    expect(prop(events(build(items))[0], "SUMMARY")).toBe("Instagram: Whitening offer");
  });

  it("describes an event with the format, the category and the text in the report's language", () => {
    const description = unescape(prop(events(build(items))[0], "DESCRIPTION")!);
    expect(description).toBe("Reel · Engagement\n\nSmile, brighter; today");
    expect(unescape(prop(events(build(items))[1], "DESCRIPTION")!)).toBe("Carousel · Lead Generation\n\nBook now");
  });

  it("writes the Arabic text for an Arabic report and falls back to the other language", () => {
    const [first, second] = events(build(items, "ar")).map((e) => unescape(prop(e, "DESCRIPTION")!));
    expect(first).toBe("Reel · Engagement\n\nابتسامة أجمل");
    expect(second).toBe("Carousel · Lead Generation\n\nBook now");
  });

  it("titles a blog entry with its article title and describes it with its meta description", () => {
    const blog = entry({ channel: "Blog", channel_key: "blog", format: "Guide", title_ar: "دليل تبييض الأسنان", title_en: "Whitening guide", meta_description_ar: "خطوات بسيطة", meta_description_en: "Simple steps" });
    const [e] = events(build([blog], "ar"));
    expect(prop(e, "SUMMARY")).toBe("دليل تبييض الأسنان");
    expect(unescape(prop(e, "DESCRIPTION")!)).toBe("Guide · Engagement\n\nخطوات بسيطة");
  });

  it("cuts a long text to 1,000 characters with an ellipsis", () => {
    const [e] = events(build([entry({ caption_en: "a".repeat(3000) })]));
    const text = unescape(prop(e, "DESCRIPTION")!).split("\n\n")[1];
    expect(text).toHaveLength(1001);
    expect(text.endsWith("…")).toBe(true);
  });

  it("does not cut a character in two", () => {
    const [e] = events(build([entry({ caption_en: "😀".repeat(1500) })]));
    const text = unescape(prop(e, "DESCRIPTION")!).split("\n\n")[1];
    expect([...text]).toHaveLength(1001);
    expect(text).not.toContain("�");
  });

  it("keeps an entry with no written text, describing its format and category only", () => {
    const [e] = events(build([entry({})]));
    expect(unescape(prop(e, "DESCRIPTION")!)).toBe("Reel · Engagement");
    const [bare] = events(build([entry({ category: undefined })]));
    expect(unescape(prop(bare, "DESCRIPTION")!)).toBe("Reel");
  });

  it("shows an unknown category as it is and never links to the report", () => {
    const [e] = events(build([entry({ category: "awareness" })]));
    expect(unescape(prop(e, "DESCRIPTION")!)).toBe("Reel · awareness");
    expect(build(items)).not.toContain("http");
  });

  it("escapes the text of a title", () => {
    const [e] = events(build([entry({ topic: "Sale, 50%; today" })]));
    expect(prop(e, "SUMMARY")).toBe("Instagram: Sale\\, 50%\\; today");
  });
});
