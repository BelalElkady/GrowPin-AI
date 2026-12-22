import { type Channel, channelGuide, type LimitIssue, limitIssues, type Part } from "@/lib/reports/channels";

// What a post is made of. Pure, so the server and the editor in the browser agree.

export const POST_STATUSES = ["draft", "internal_review", "ready", "with_client", "changes_requested", "approved", "posted"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

// Whether a post in this status may go to the client, or have an approval recorded, as the database's
// check_sendable decides.
export const sendable = (status: PostStatus, internalReview: boolean): boolean =>
  status === "ready" || (!internalReview && (status === "draft" || status === "changes_requested"));

// A post whose link ran out is ready to send again, though its row says so only after the next change
// to one of the client's posts or the worker's next clean-up. Every change closes the link first, so what
// is offered for this status works.
export const currentStatus = (status: PostStatus, items: { decision: string | null; closed_at: string | null; approval_links: { expires_at: string } | null }[]): PostStatus => {
  const until = status === "with_client" && items.find((i) => !i.decision && !i.closed_at)?.approval_links?.expires_at;
  return until && Date.parse(until) <= Date.now() ? "ready" : status;
};

export const POST_LANGUAGES = ["ar", "en", "both"] as const;
export type PostLanguage = (typeof POST_LANGUAGES)[number];

// A post's text by part: "topic", "caption_ar", "cta", ...
export type PostContent = Partial<Record<string, string>>;

export const languagesOf = (language: PostLanguage): readonly ("ar" | "en")[] => (language === "both" ? ["ar", "en"] : [language]);

// The parts the client never sees: they stay with the team. The database's client page and whatever
// sends posts to clients must leave out exactly these.
export const INTERNAL_FIELDS = ["category", "pillar", "visual_direction", "aspect_ratio", "image_prompt"] as const;

// The fields the editor shows, in order. A stored post may hold more (a calendar's image prompt),
// which saving keeps.
export function editableFields(channel: Channel, language: PostLanguage): string[] {
  const guide = channelGuide(channel);
  return ["topic", ...languagesOf(language).flatMap((l) => guide.parts.map((part) => `${part}_${l}`)), ...guide.neutral, "visual_direction"];
}

export type FieldName = { part: string; language: "ar" | "en" | null };

export function fieldName(field: string): FieldName {
  const m = /^(.*)_(ar|en)$/.exec(field);
  return m ? { part: m[1], language: m[2] as "ar" | "en" } : { part: field, language: null };
}

export type PostIssue = { field: string; kind: "empty" } | ({ kind: "limit" } & LimitIssue);

// Why a post may not be sent: its main text is missing in a language it is written in, or a part
// breaks the channel's limits. Empty when it may be sent.
export function postIssues(channel: Channel, language: PostLanguage, content: PostContent): PostIssue[] {
  const main: Part = channelGuide(channel).kind === "blog" ? "body" : "caption";
  const empty = languagesOf(language)
    .map((l) => `${main}_${l}`)
    .filter((field) => !content[field]?.trim())
    .map((field): PostIssue => ({ kind: "empty", field }));
  return [...empty, ...limitIssues(channel, content).map((i): PostIssue => ({ kind: "limit", ...i }))];
}
