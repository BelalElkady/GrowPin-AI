// What a person must answer before a content calendar is made, and everything those answers settle:
// how many posts, on which dates, for which channels, and which parts of each post are written.
// Only what is chosen here is produced, so a small calendar costs less than a full one.
// Keep in step with private.valid_calendar_options (supabase/migrations/20261208000200).
import { z } from "zod";

export const PLATFORMS = ["instagram_facebook", "linkedin"] as const;
export const LENGTHS = ["2w", "1m", "3m"] as const;
export const PER_WEEK = [2, 3, 4] as const;
export const POST_LANGUAGES = ["ar", "en", "both"] as const;

export const calendarOptions = z.strictObject({
  platforms: z.array(z.enum(PLATFORMS)).min(1).max(PLATFORMS.length),
  length: z.enum(LENGTHS),
  per_week: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  language: z.enum(POST_LANGUAGES),
  // Extras, each of which costs more.
  designer_notes: z.boolean(),
  image_prompts: z.boolean(),
  // The Marketing Director's written summary; without it the content plan's own overview is used.
  summary: z.boolean(),
  // The independent quality check. Without it the report is marked "not checked".
  review: z.boolean(),
});

export type CalendarOptions = z.infer<typeof calendarOptions>;

export function parseCalendarOptions(raw: unknown): CalendarOptions | null {
  const p = calendarOptions.safeParse(raw);
  return p.success ? p.data : null;
}

const WEEKS: Record<CalendarOptions["length"], number> = { "2w": 2, "1m": 4, "3m": 12 };

export const postCount = (o: Pick<CalendarOptions, "length" | "per_week">) => WEEKS[o.length] * o.per_week;

// Posting weekdays (0 is Sunday), as the planning sheet spaces them: every two or three days.
const WEEKDAYS: Record<CalendarOptions["per_week"], number[]> = { 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 4, 6] };

// The dates of the posts: the chosen weekdays, from the day after `today` (YYYY-MM-DD).
export function scheduleDates(o: Pick<CalendarOptions, "length" | "per_week">, today: string): string[] {
  const day = new Date(`${today}T00:00:00Z`);
  const out: string[] = [];
  while (out.length < postCount(o)) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (WEEKDAYS[o.per_week].includes(day.getUTCDay())) out.push(day.toISOString().slice(0, 10));
  }
  return out;
}

const CHANNEL: Record<(typeof PLATFORMS)[number], string> = { instagram_facebook: "Instagram & Facebook", linkedin: "LinkedIn" };

export const channelName = (o: Pick<CalendarOptions, "platforms">) =>
  PLATFORMS.filter((p) => o.platforms.includes(p))
    .map((p) => CHANNEL[p])
    .join(" + ");

// Every part of a post the full planning sheet has.
export const ALL_FIELDS = [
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
] as const;
export type PostField = (typeof ALL_FIELDS)[number] | "pinned_comment_en";

// The parts to write for these answers. The lead capture is in Arabic when the posts are, and in
// English only for an English calendar.
export function postFields(o: CalendarOptions): PostField[] {
  const languages = o.language === "both" ? (["ar", "en"] as const) : ([o.language] as const);
  const fields: PostField[] = ["category", "pillar", "format", "cta"];
  for (const l of languages) {
    fields.push(`on_screen_${l}`, `hashtags_${l}`);
    if (o.platforms.includes("instagram_facebook")) fields.push(`caption_social_${l}`);
    if (o.platforms.includes("linkedin")) fields.push(`caption_linkedin_${l}`);
  }
  fields.push(o.language === "en" ? "pinned_comment_en" : "pinned_comment_ar");
  if (o.designer_notes) fields.push("visual_direction", "aspect_ratio");
  if (o.image_prompts) fields.push("image_prompt");
  return fields;
}
