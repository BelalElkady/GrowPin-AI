// A content calendar's posts. The specialists plan the dates; the calendar writer then writes each
// post in full, a few at a time. Which posts exist, their dates, their numbering and the mix of
// engagement and lead generation are settled here, not left to the model.
import type { z } from "zod";
import { type calendarOutput, type POST_CATEGORIES, reportData } from "@/lib/ai/schemas";
import { textDirection } from "@/lib/i18n/direction";
import { ALL_FIELDS, channelName, scheduleDates, type CalendarOptions, type PostField } from "./calendar-options";
import type { ReportData } from "./model";

export type CalendarEntry = ReportData["calendar"][number];
type FullPost = z.infer<typeof calendarOutput>["posts"][number];
type Required = "ref" | "idea" | "category" | "pillar" | "format";
// A written post. Which parts it carries depends on what the calendar asked for.
export type CalendarPost = Pick<FullPost, Required> & Partial<Omit<FullPost, Required>> & { pinned_comment_en?: string };
export type PostCategory = (typeof POST_CATEGORIES)[number];
export type CalendarSlot = { ref: number; date: string; channel: string; format: string; topic: string; category: PostCategory };

export const CALENDAR_MAX = 60;
export const CALENDAR_BATCH = 4;
const ON_SCREEN_WORDS = 12;
// Of every five posts, three engage and two ask for the lead: about 60/40.
const MIX: PostCategory[] = ["engagement", "lead_generation", "engagement", "lead_generation", "engagement"];

// The plan's dated entries, from the content specialist when it gave any, in date order.
export function calendarSkeleton(outputs: { agent: string; data: unknown }[]): CalendarSlot[] {
  const entries = outputs.map((o) => {
    const p = reportData.safeParse((o.data as { data?: unknown } | null)?.data);
    return { agent: o.agent, calendar: p.success ? p.data.calendar : [] };
  });
  const content = entries.find((e) => e.agent === "content_social" && e.calendar.length);
  const all = content ? content.calendar : entries.flatMap((e) => e.calendar);
  const seen = new Set<string>();
  return all
    .filter((e) => {
      const key = `${e.date}|${e.topic.trim().toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, CALENDAR_MAX)
    .map((e, i) => ({ ref: i + 1, date: e.date, channel: e.channel, format: e.format, topic: e.topic, category: MIX[i % MIX.length] }));
}

// The posts of a calendar whose questions were answered: their number, dates and channels come
// from the answers. The specialist's entries give each its topic and format, in order; a date it
// listed nothing for is left to the writer.
export function plannedSlots(o: CalendarOptions, today: string, outputs: { agent: string; data: unknown }[]): CalendarSlot[] {
  const listed = calendarSkeleton(outputs);
  return scheduleDates(o, today).map((date, i) => ({
    ref: i + 1,
    date,
    channel: channelName(o),
    format: listed[i]?.format ?? "",
    topic: listed[i]?.topic ?? "",
    category: MIX[i % MIX.length],
  }));
}

export const batches = <T>(items: T[], size = CALENDAR_BATCH): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

const ARABIC: PostField[] = ["on_screen_ar", "caption_social_ar", "caption_linkedin_ar"];
const ENGLISH: PostField[] = ["on_screen_en", "caption_social_en", "caption_linkedin_en", "pinned_comment_en"];

// What is wrong with a batch of written posts, in words the writer can act on (empty: fine).
// `fields` are the parts this calendar asked for.
export function calendarGaps(slots: CalendarSlot[], posts: CalendarPost[], fields: readonly PostField[] = ALL_FIELDS): string[] {
  const out: string[] = [];
  const pinned = fields.includes("pinned_comment_en") ? "pinned_comment_en" : "pinned_comment_ar";
  for (const slot of slots) {
    const p = posts.find((x) => x.ref === slot.ref);
    if (!p) {
      out.push(`post ${slot.ref} is missing: write every post listed, with its number in "ref"`);
      continue;
    }
    const text = (f: PostField) => (p[f] ?? "").trim();
    for (const f of fields) if (f !== pinned && !text(f)) out.push(`post ${p.ref}: ${f} is empty`);
    for (const f of ARABIC) if (fields.includes(f) && text(f) && textDirection(text(f)) !== "rtl") out.push(`post ${p.ref}: ${f} must be in Arabic`);
    for (const f of ENGLISH) if (fields.includes(f) && textDirection(text(f)) === "rtl") out.push(`post ${p.ref}: ${f} must be in English`);
    for (const f of ["on_screen_ar", "on_screen_en"] as const)
      if (fields.includes(f) && text(f).split(/\s+/).length > ON_SCREEN_WORDS) out.push(`post ${p.ref}: ${f} is too long, keep it to 5 to 10 words`);
    if (p.category === "lead_generation" && !text(pinned)) out.push(`post ${p.ref}: a lead generation post needs ${pinned}`);
  }
  return out;
}

// The finished calendar: each written post on its planned date and channel. A date whose post was
// never written keeps what the plan said about it.
export function mergePosts(slots: CalendarSlot[], posts: CalendarPost[]): CalendarEntry[] {
  return slots.map((slot) => {
    const found = posts.find((p) => p.ref === slot.ref);
    const plan = { date: slot.date, channel: slot.channel, format: slot.format, topic: slot.topic };
    if (!found) return { ...plan, category: slot.category };
    const { ref, idea, ...post } = found;
    void ref; // The number only ties an answer to its date; the report has no use for it.
    const merged: CalendarEntry = { ...plan, ...post, topic: idea };
    // Only a lead generation post asks for a comment.
    if (post.category !== "lead_generation") {
      if (merged.pinned_comment_ar !== undefined) merged.pinned_comment_ar = "";
      if (merged.pinned_comment_en !== undefined) merged.pinned_comment_en = "";
    }
    return merged;
  });
}

// Whether the calendar holds written posts, not only a plan of dates (older reports).
export const hasPosts = (items: CalendarEntry[]) =>
  items.some((i) => !!(i.caption_social_en || i.caption_social_ar || i.caption_linkedin_en || i.caption_linkedin_ar));

export type MonthMix = { month: string; engagement: number; leadGeneration: number; total: number };

export function monthlyMix(items: CalendarEntry[]): MonthMix[] {
  const months = new Map<string, MonthMix>();
  for (const i of items) {
    const month = i.date.slice(0, 7);
    const m = months.get(month) ?? { month, engagement: 0, leadGeneration: 0, total: 0 };
    if (i.category === "engagement") m.engagement += 1;
    if (i.category === "lead_generation") m.leadGeneration += 1;
    m.total += 1;
    months.set(month, m);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

// Week of the month, counted in sevens from the 1st, as the planning sheet numbers them.
export const weekOfMonth = (date: string) => Math.ceil(Number(date.slice(8, 10)) / 7);
