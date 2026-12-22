// What a person must answer before a content calendar is made, and everything those answers settle:
// the channel, how many posts or articles, on which dates, and which parts of each are written.
// Only what is chosen here is produced, so a small calendar costs less than a full one.
// Keep in step with private.valid_calendar_options (supabase/migrations/20261214000100).
import { z } from "zod";
import { CHANNELS, channelGuide, type Channel, type LegacyPart, type NeutralPart, type Part } from "./channels";

export const LENGTHS = ["2w", "1m", "3m"] as const;
export const PER_WEEK = [2, 3, 4] as const;
export const ARTICLES_PER_WEEK = [1, 2] as const;
export const ARTICLE_LENGTHS = ["short", "long"] as const;
export const ARTICLE_WORDS: Record<(typeof ARTICLE_LENGTHS)[number], number> = { short: 800, long: 1500 };
export const POST_LANGUAGES = ["ar", "en", "both"] as const;
export const AUDIENCE_MAX = 500;
// Posts a social writer answers in one step. An article is a step of its own.
export const CALENDAR_BATCH = 4;

export const calendarOptions = z
  .strictObject({
    channel: z.enum(CHANNELS),
    // Who follows the client on this channel, when the agency knows better than the channel's norm.
    audience: z.string().max(AUDIENCE_MAX),
    length: z.enum(LENGTHS),
    // Posts a week, or articles a week for a blog.
    per_week: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    article_length: z.enum(ARTICLE_LENGTHS).nullable(),
    language: z.enum(POST_LANGUAGES),
    // Extras, each of which costs more. For a blog, image_prompts is its featured image.
    designer_notes: z.boolean(),
    image_prompts: z.boolean(),
    // The Marketing Director's written summary; without it the content plan's own overview is used.
    summary: z.boolean(),
    // The independent quality check. Without it the report is marked "not checked".
    review: z.boolean(),
  })
  .refine((o) =>
    o.channel === "blog"
      ? o.per_week <= 2 && o.article_length !== null && !o.designer_notes
      : o.per_week >= 2 && o.article_length === null,
  );

export type CalendarOptions = z.infer<typeof calendarOptions>;

export function parseCalendarOptions(raw: unknown): CalendarOptions | null {
  const p = calendarOptions.safeParse(raw);
  return p.success ? p.data : null;
}

// Calendars started before a channel was chosen: one post per date for the platforms ticked. Runs
// started that way are still finished, shown and downloaded as they were.
export const PLATFORMS = ["instagram_facebook", "linkedin"] as const;

export const legacyCalendarOptions = z.strictObject({
  platforms: z.array(z.enum(PLATFORMS)).min(1).max(PLATFORMS.length),
  length: z.enum(LENGTHS),
  per_week: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  language: z.enum(POST_LANGUAGES),
  designer_notes: z.boolean(),
  image_prompts: z.boolean(),
  summary: z.boolean(),
  review: z.boolean(),
});

export type LegacyCalendarOptions = z.infer<typeof legacyCalendarOptions>;

export function parseLegacyCalendarOptions(raw: unknown): LegacyCalendarOptions | null {
  const p = legacyCalendarOptions.safeParse(raw);
  return p.success ? p.data : null;
}

const WEEKS: Record<(typeof LENGTHS)[number], number> = { "2w": 2, "1m": 4, "3m": 12 };
type Cadence = { length: (typeof LENGTHS)[number]; per_week: CalendarOptions["per_week"] };

export const postCount = (o: Cadence) => WEEKS[o.length] * o.per_week;

// Posting weekdays (0 is Sunday), as the planning sheet spaces them: every two or three days.
const WEEKDAYS: Record<CalendarOptions["per_week"], number[]> = { 1: [2], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 4, 6] };

// The dates of the posts: the chosen weekdays, from the day after `today` (YYYY-MM-DD).
export function scheduleDates(o: Cadence, today: string): string[] {
  const day = new Date(`${today}T00:00:00Z`);
  const out: string[] = [];
  while (out.length < postCount(o)) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (WEEKDAYS[o.per_week].includes(day.getUTCDay())) out.push(day.toISOString().slice(0, 10));
  }
  return out;
}

const CHANNEL: Record<(typeof PLATFORMS)[number], string> = { instagram_facebook: "Instagram & Facebook", linkedin: "LinkedIn" };

export const channelName = (o: Pick<LegacyCalendarOptions, "platforms">) =>
  PLATFORMS.filter((p) => o.platforms.includes(p))
    .map((p) => CHANNEL[p])
    .join(" + ");

type Language = "ar" | "en";
export type PostField = `${Part}_${Language}` | `${LegacyPart}_${Language}` | NeutralPart;

// Every part of a post the old planning sheet has: what a calendar with no answers is written with.
export const LEGACY_FIELDS = [
  "category",
  "pillar",
  "format",
  "on_screen_ar",
  "on_screen_en",
  "caption_social_ar",
  "caption_social_en",
  "caption_linkedin_ar",
  "caption_linkedin_en",
  "cta",
  "hashtags_ar",
  "hashtags_en",
  "pinned_comment_ar",
  "visual_direction",
  "image_prompt",
  "aspect_ratio",
] as const satisfies readonly PostField[];

const inBoth = <P extends string>(parts: readonly P[]) => parts.flatMap((p) => [`${p}_ar`, `${p}_en`] as const);

// Every part a written post can hold.
// Keep in step with private.valid_post_content (supabase/migrations/20261222000200_posts.sql), which
// takes these, without caption_social and caption_linkedin, and a topic.
export const ALL_FIELDS: readonly PostField[] = [
  "category",
  "pillar",
  "format",
  "cta",
  "sound",
  "visual_direction",
  "aspect_ratio",
  "image_prompt",
  ...inBoth(["on_screen", "caption", "caption_social", "caption_linkedin", "hashtags", "script", "title", "meta_description", "slug", "focus_keyword", "body", "pinned_comment"] as const),
];

const languagesOf = (language: (typeof POST_LANGUAGES)[number]): readonly Language[] => (language === "both" ? ["ar", "en"] : [language]);

// The parts to write for these answers: the channel's, in each language. `only` keeps one language,
// for an article written on its own; the parts that have no language go with the first. The lead
// capture is in Arabic when the posts are, and in English only for an English calendar.
export function postFields(o: CalendarOptions, only?: Language): PostField[] {
  const guide = channelGuide(o.channel);
  const first: Language = o.language === "en" ? "en" : "ar";
  const shared = !only || only === first;
  const fields: PostField[] = shared ? [...guide.neutral] : [];
  for (const l of only ? [only] : languagesOf(o.language))
    for (const part of guide.parts) if (part !== "pinned_comment") fields.push(`${part}_${l}`);
  if (guide.pinned) fields.push(`pinned_comment_${first}`);
  if (o.designer_notes) fields.push("visual_direction", "aspect_ratio");
  if (o.image_prompts && shared) fields.push("image_prompt");
  return fields;
}

export function legacyPostFields(o: LegacyCalendarOptions): PostField[] {
  const fields: PostField[] = ["category", "pillar", "format", "cta"];
  for (const l of languagesOf(o.language)) {
    fields.push(`on_screen_${l}`, `hashtags_${l}`);
    if (o.platforms.includes("instagram_facebook")) fields.push(`caption_social_${l}`);
    if (o.platforms.includes("linkedin")) fields.push(`caption_linkedin_${l}`);
  }
  fields.push(o.language === "en" ? "pinned_comment_en" : "pinned_comment_ar");
  if (o.designer_notes) fields.push("visual_direction", "aspect_ratio");
  if (o.image_prompts) fields.push("image_prompt");
  return fields;
}

// One writing step: the posts it answers, the parts it writes, and for an article its language.
export type WriterBatch = { refs: number[]; fields: PostField[]; language: Language | null };

// Everything the worker needs from a run's answers, old or new.
export type CalendarSpec = {
  // Null for a calendar answered before channels were chosen.
  channel: Channel | null;
  channelName: string;
  count: number;
  dates: string[];
  language: (typeof POST_LANGUAGES)[number];
  audience: string;
  // Words an article should run to; null for social posts.
  words: number | null;
  writer: "calendar_writer" | "article_writer";
  fields: PostField[];
  summary: boolean;
  review: boolean;
  batches: (refs: number[]) => WriterBatch[];
};

const chunks = (refs: number[], size: number) => Array.from({ length: Math.ceil(refs.length / size) }, (_, i) => refs.slice(i * size, (i + 1) * size));
const inFours = (fields: PostField[]) => (refs: number[]) => chunks(refs, CALENDAR_BATCH).map((r) => ({ refs: r, fields, language: null }));

// `today` (YYYY-MM-DD) is the day the run was started. Null when there are no answers to follow.
export function calendarSpec(raw: unknown, today: string): CalendarSpec | null {
  const o = parseCalendarOptions(raw);
  if (o) {
    const dates = scheduleDates(o, today);
    const fields = postFields(o);
    const article = o.channel === "blog";
    return {
      channel: o.channel,
      channelName: channelGuide(o.channel).name,
      count: dates.length,
      dates,
      language: o.language,
      audience: o.audience.trim(),
      words: o.article_length ? ARTICLE_WORDS[o.article_length] : null,
      writer: article ? "article_writer" : "calendar_writer",
      fields,
      summary: o.summary,
      review: o.review,
      batches: article
        ? (refs) => refs.flatMap((ref) => languagesOf(o.language).map((language) => ({ refs: [ref], fields: postFields(o, language), language })))
        : inFours(fields),
    };
  }
  const old = parseLegacyCalendarOptions(raw);
  if (!old) return null;
  const dates = scheduleDates(old, today);
  const fields = legacyPostFields(old);
  return {
    channel: null,
    channelName: channelName(old),
    count: dates.length,
    dates,
    language: old.language,
    audience: "",
    words: null,
    writer: "calendar_writer",
    fields,
    summary: old.summary,
    review: old.review,
    batches: inFours(fields),
  };
}
