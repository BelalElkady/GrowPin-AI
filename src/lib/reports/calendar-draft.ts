// The calendar's answers while they are being given. Nothing required is chosen in advance, so each
// is a choice the person made; the extras that cost more start switched off.
import { calendarOptions, postCount, type CalendarOptions } from "./calendar-options";
import type { Channel } from "./channels";

export type CalendarDraft = Omit<CalendarOptions, "channel" | "length" | "per_week" | "language"> & {
  channel: CalendarOptions["channel"] | null;
  length: CalendarOptions["length"] | null;
  per_week: CalendarOptions["per_week"] | null;
  language: CalendarOptions["language"] | null;
};

export const EMPTY_CALENDAR: CalendarDraft = {
  channel: null,
  audience: "",
  length: null,
  per_week: null,
  article_length: null,
  language: null,
  designer_notes: false,
  image_prompts: false,
  summary: false,
  review: true,
};

// Another channel keeps what still applies and drops the rest, so what is sent is never a mix the
// server refuses: a blog counts articles (1 or 2) and has no designer notes.
export function withChannel(draft: CalendarDraft, channel: Channel): CalendarDraft {
  const blog = channel === "blog";
  const fits = draft.per_week !== null && (blog ? draft.per_week <= 2 : draft.per_week >= 2);
  return {
    ...draft,
    channel,
    per_week: fits ? draft.per_week : null,
    article_length: blog ? draft.article_length : null,
    designer_notes: blog ? false : draft.designer_notes,
  };
}

// The finished answers, or null while a required one is missing.
export function completeCalendar(draft: CalendarDraft): CalendarOptions | null {
  const p = calendarOptions.safeParse(draft);
  return p.success ? p.data : null;
}

// How many posts or articles the answers ask for: a blog in both languages writes each date twice.
export function writtenCount(draft: CalendarDraft): number | null {
  const o = completeCalendar(draft);
  return o && postCount(o) * (o.channel === "blog" && o.language === "both" ? 2 : 1);
}
