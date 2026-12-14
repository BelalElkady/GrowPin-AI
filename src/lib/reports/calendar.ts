// A content calendar's posts. The specialists plan the dates; the calendar writer then writes each
// post in full, a few at a time. Which posts exist, their dates, their numbering and the mix of
// engagement and lead generation are settled here, not left to the model.
import type { z } from "zod";
import { type fullPost, type POST_CATEGORIES, reportData } from "@/lib/ai/schemas";
import { textDirection } from "@/lib/i18n/direction";
import { CALENDAR_BATCH, LEGACY_FIELDS, type CalendarSpec, type PostField } from "./calendar-options";
import { articleIssues, channelGuide, entryParts, limitIssues, type Channel } from "./channels";
import type { ReportData } from "./model";

export type CalendarEntry = ReportData["calendar"][number];
type FullPost = z.infer<typeof fullPost>;
type Required = "ref" | "idea";
// A written post. Which parts it carries depends on what the calendar asked for.
export type CalendarPost = Pick<FullPost, Required> & Partial<Omit<FullPost, Required>>;
export type PostCategory = (typeof POST_CATEGORIES)[number];
export type CalendarSlot = { ref: number; date: string; channel: string; format: string; topic: string; category: PostCategory };

export const CALENDAR_MAX = 60;
export { CALENDAR_BATCH };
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
export function plannedSlots(spec: Pick<CalendarSpec, "dates" | "channelName">, outputs: { agent: string; data: unknown }[]): CalendarSlot[] {
  const listed = calendarSkeleton(outputs);
  return spec.dates.map((date, i) => ({
    ref: i + 1,
    date,
    channel: spec.channelName,
    format: listed[i]?.format ?? "",
    topic: listed[i]?.topic ?? "",
    category: MIX[i % MIX.length],
  }));
}

export const batches = <T>(items: T[], size = CALENDAR_BATCH): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

// Parts whose language is in their name, but which may rightly be Latin in an Arabic calendar.
const ANY_SCRIPT = /^(slug|hashtags|focus_keyword)_/;
const UNITS = { chars: "chars", words: "words", tags: "tags" } as const;

// How a batch is checked beyond being there: the channel's limits, and for an article its length.
export type GapRules = { channel: Channel; words: number | null; language: "ar" | "en" | null };

function channelGaps(post: CalendarPost, fields: readonly PostField[], rules: GapRules): string[] {
  const out = limitIssues(rules.channel, post)
    .filter((i) => fields.includes(i.field as PostField))
    .map((i) => {
      if (i.min !== undefined && i.got < i.min) return `${i.field} has ${i.got} ${UNITS[i.unit]}, use ${i.min} to ${i.max}`;
      const each = rules.channel === "x" && i.field.startsWith("caption") ? " (each post of the thread); separate posts with a blank line, and the hashtags count in the last one" : rules.channel === "snapchat" && i.field.startsWith("on_screen") ? " (each snap)" : "";
      return `${i.field} is ${i.got} ${UNITS[i.unit]}, keep it to ${i.max}${each}`;
    });
  if (channelGuide(rules.channel).kind === "blog" && rules.words)
    for (const l of rules.language ? [rules.language] : (["ar", "en"] as const))
      if (fields.includes(`body_${l}`)) out.push(...articleIssues(post, l, rules.words));
  return out;
}

// What is wrong with a batch of written posts, in words the writer can act on (empty: fine).
// `fields` are the parts this calendar asked for; `rules` is there when it was made for a channel.
export function calendarGaps(slots: CalendarSlot[], posts: CalendarPost[], fields: readonly PostField[] = LEGACY_FIELDS, rules?: GapRules): string[] {
  const out: string[] = [];
  const pinned = fields.find((f) => f.startsWith("pinned_comment_"));
  for (const slot of slots) {
    const p = posts.find((x) => x.ref === slot.ref);
    if (!p) {
      out.push(`post ${slot.ref} is missing: write every post listed, with its number in "ref"`);
      continue;
    }
    const text = (f: PostField) => String((p as Partial<Record<PostField, string>>)[f] ?? "").trim();
    for (const f of fields) if (f !== pinned && !text(f)) out.push(`post ${p.ref}: ${f} is empty`);
    for (const f of fields) {
      if (ANY_SCRIPT.test(f) || !text(f)) continue;
      if (f.endsWith("_ar") && textDirection(text(f)) !== "rtl") out.push(`post ${p.ref}: ${f} must be in Arabic`);
      if (f.endsWith("_en") && textDirection(text(f)) === "rtl") out.push(`post ${p.ref}: ${f} must be in English`);
    }
    if (rules) out.push(...channelGaps(p, fields, rules).map((g) => `post ${p.ref}: ${g}`));
    else
      for (const f of ["on_screen_ar", "on_screen_en"] as const)
        if (fields.includes(f) && text(f).split(/\s+/).length > ON_SCREEN_WORDS) out.push(`post ${p.ref}: ${f} is too long, keep it to 5 to 10 words`);
    // A batch that was not asked for the category (an article's second language) takes the plan's.
    if (pinned && (p.category ?? slot.category) === "lead_generation" && !text(pinned))
      out.push(`post ${p.ref}: a lead generation post needs ${pinned}`);
  }
  return out;
}

// The finished calendar: each written post on its planned date and channel. A date whose post was
// never written keeps what the plan said about it.
export function mergePosts(slots: CalendarSlot[], posts: CalendarPost[], channel: Channel | null = null): CalendarEntry[] {
  return slots.map((slot) => {
    // An article in two languages is answered twice; the first answer wins where both say something.
    const found = posts.filter((p) => p.ref === slot.ref);
    const plan = { date: slot.date, channel: slot.channel, format: slot.format, topic: slot.topic, ...(channel ? { channel_key: channel } : {}) };
    if (!found.length) return { ...plan, category: slot.category };
    const { ref, idea, ...post } = Object.assign({}, ...[...found].reverse()) as CalendarPost;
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
  items.some(
    (i) =>
      !!(i.caption_social_en || i.caption_social_ar || i.caption_linkedin_en || i.caption_linkedin_ar || i.caption_en || i.caption_ar || i.body_en || i.body_ar) ||
      (!!i.channel_key && entryParts(i).length > 0),
  );

// Whether the calendar holds blog articles, which can be had as a document.
export const hasArticles = (items: CalendarEntry[]) => items.some((i) => i.channel_key === "blog" && hasPosts([i]));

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
