import { describe, expect, it } from "vitest";
import { completeCalendar, EMPTY_CALENDAR, withChannel, writtenCount, type CalendarDraft } from "@/lib/reports/calendar-draft";

const filled = (patch: Partial<CalendarDraft>): CalendarDraft => ({ ...EMPTY_CALENDAR, channel: "instagram", length: "1m", per_week: 3, language: "en", ...patch });

describe("answering the calendar's questions", () => {
  it("starts with nothing chosen and the quality check on", () => {
    expect(EMPTY_CALENDAR).toMatchObject({ channel: null, length: null, per_week: null, language: null, review: true });
    expect(completeCalendar(EMPTY_CALENDAR)).toBeNull();
    expect(completeCalendar(filled({}))).toMatchObject({ channel: "instagram" });
  });

  it("counts what will be written: a blog in both languages is two articles a date", () => {
    expect(writtenCount(EMPTY_CALENDAR)).toBeNull();
    expect(writtenCount(filled({ language: "both" }))).toBe(12);
    const blog = filled({ channel: "blog", length: "2w", per_week: 1, article_length: "short" });
    expect(writtenCount(blog)).toBe(2);
    expect(writtenCount({ ...blog, language: "both" })).toBe(4);
  });

  it("clears answers that do not fit a new channel", () => {
    const toBlog = withChannel(filled({ designer_notes: true, per_week: 4, image_prompts: true }), "blog");
    expect(toBlog).toMatchObject({ channel: "blog", designer_notes: false, per_week: null, article_length: null, image_prompts: true, length: "1m", language: "en" });
    expect(completeCalendar({ ...toBlog, per_week: 1, article_length: "short" })).not.toBeNull();

    const toSocial = withChannel(filled({ channel: "blog", per_week: 1, article_length: "long" }), "tiktok");
    expect(toSocial).toMatchObject({ channel: "tiktok", per_week: null, article_length: null });

    expect(withChannel(filled({ channel: "blog", per_week: 2, article_length: "long" }), "x").per_week).toBe(2);
    expect(withChannel(filled({ per_week: 2 }), "blog").per_week).toBe(2);
  });
});
