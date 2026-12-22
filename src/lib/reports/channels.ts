// What each channel a content calendar can be made for is like: who reads it, how to speak to them,
// what a post there is made of, and the limits the app checks. The agents are given the text; the
// writer's answer, the report and the downloads follow the parts.

export const CHANNELS = ["instagram", "facebook", "linkedin", "tiktok", "snapchat", "x", "youtube", "blog"] as const;
export type Channel = (typeof CHANNELS)[number];

// A part written in a language, stored as <part>_ar and <part>_en.
export type Part =
  | "on_screen"
  | "caption"
  | "hashtags"
  | "script"
  | "title"
  | "meta_description"
  | "slug"
  | "focus_keyword"
  | "body"
  | "pinned_comment";
export type NeutralPart = "category" | "pillar" | "format" | "cta" | "sound" | "visual_direction" | "aspect_ratio" | "image_prompt";
// Parts only calendars made before channels were chosen have.
export type LegacyPart = "caption_social" | "caption_linkedin";

export type LimitIssue = { field: string; got: number; max: number; min?: number; unit: "chars" | "words" | "tags" };

// A limit on a thread or a snap story applies to each of its posts or snaps.
type Limit = { part: Part; unit: LimitIssue["unit"]; max: number; min?: number };

export type ChannelGuide = {
  key: Channel;
  name: string;
  kind: "social" | "blog";
  audience: string;
  tone: string;
  formats: string[];
  parts: Part[];
  neutral: NeutralPart[];
  pinned: boolean;
  rules: string[];
  limits: Limit[];
};

const SOCIAL: NeutralPart[] = ["category", "pillar", "format", "cta"];
const HOOK: Limit = { part: "on_screen", unit: "words", max: 12 };

const GUIDES: Record<Channel, Omit<ChannelGuide, "key">> = {
  instagram: {
    name: "Instagram",
    kind: "social",
    audience: "Visual browsers, mostly under 35, who scroll fast and stop for a strong image or first line.",
    tone: "Warm, direct and short. The hook comes first and speaks to one reader.",
    formats: ["Reel", "carousel", "single image", "story"],
    parts: ["on_screen", "caption", "hashtags", "pinned_comment"],
    neutral: SOCIAL,
    pinned: true,
    rules: [
      "on_screen is the hook shown on the image or video, at most 12 words.",
      "caption is two to four short sentences, at most 2,200 characters, ending with the invitation to act.",
      "hashtags are 3 to 5 hashtags separated by spaces, never more than 5.",
    ],
    limits: [HOOK, { part: "caption", unit: "chars", max: 2200 }, { part: "hashtags", unit: "tags", min: 3, max: 5 }],
  },
  facebook: {
    name: "Facebook",
    kind: "social",
    audience: "A broader, older audience that values community, family and local news, and reads a little longer.",
    tone: "Story-led and conversational, inviting a reply. A link can go out from the post.",
    formats: ["image post", "video", "Reel", "link post"],
    parts: ["on_screen", "caption", "hashtags", "pinned_comment"],
    neutral: SOCIAL,
    pinned: true,
    rules: [
      "on_screen is the line shown on the image or video, at most 12 words.",
      "caption tells a short story in three to six sentences and ends with a question or an invitation; where a link helps, end with [link].",
      "hashtags are 1 to 3 hashtags separated by spaces, never more than 3.",
    ],
    limits: [HOOK, { part: "hashtags", unit: "tags", min: 0, max: 3 }],
  },
  linkedin: {
    name: "LinkedIn",
    kind: "social",
    audience: "Professionals and decision makers reading during the working day, who weigh what a post teaches them.",
    tone: "A business register that opens with an observation the reader recognises. No slang.",
    formats: ["text post", "document carousel", "image", "short video"],
    parts: ["on_screen", "caption", "hashtags", "pinned_comment"],
    neutral: SOCIAL,
    pinned: true,
    rules: [
      "on_screen is the headline of the image or of the carousel's cover slide.",
      "caption opens with an insight, runs three to eight short sentences and is at most 3,000 characters.",
      "hashtags are 3 to 5 professional hashtags separated by spaces.",
    ],
    limits: [{ part: "caption", unit: "chars", max: 3000 }, { part: "hashtags", unit: "tags", min: 3, max: 5 }],
  },
  tiktok: {
    name: "TikTok",
    kind: "social",
    audience: "A young audience that wants entertainment first and leaves a video in two seconds if nothing happens.",
    tone: "Native, fast and led by a person, never an advertisement read aloud.",
    formats: ["short video (15 to 60 seconds)"],
    parts: ["on_screen", "script", "caption", "hashtags", "pinned_comment"],
    neutral: [...SOCIAL, "sound"],
    pinned: true,
    rules: [
      "on_screen is the hook said and shown in the first 2 seconds, at most 12 words.",
      "script is the video, one scene per line: what is seen, what is said, and the text on screen.",
      "sound names the kind of audio or trend that fits, in one line.",
      "caption is one or two short sentences.",
      "hashtags are 3 to 5 hashtags separated by spaces.",
    ],
    limits: [HOOK, { part: "caption", unit: "chars", max: 2200 }, { part: "hashtags", unit: "tags", min: 3, max: 5 }],
  },
  snapchat: {
    name: "Snapchat",
    kind: "social",
    audience: "Young people sharing everyday moments; heavily used in Saudi Arabia and the Gulf.",
    tone: "Casual, personal and playful, like a message from someone they know.",
    formats: ["story (3 to 6 snaps)", "Spotlight video"],
    parts: ["on_screen", "script", "caption"],
    neutral: SOCIAL,
    pinned: false,
    rules: [
      "script is the story snap by snap, one snap per line: what the camera shows and what is said.",
      "on_screen is the text on each snap, one line per snap, at most 12 words a line.",
      "caption is one short line. There are no hashtags or comments; the call to action is in the last snap.",
    ],
    limits: [{ part: "on_screen", unit: "words", max: 12 }],
  },
  x: {
    name: "X",
    kind: "social",
    audience: "Quick readers who follow news and opinion and reply to a clear point of view.",
    tone: "Sharp, opinionated and conversational. One idea per post.",
    formats: ["single post", "thread (3 to 6 posts)"],
    parts: ["caption", "hashtags", "pinned_comment"],
    neutral: SOCIAL,
    pinned: true,
    rules: [
      "caption is the post itself, or a thread of 3 to 6 posts with a blank line between posts.",
      "Every post, and every post in a thread, is at most 280 characters, hashtags included.",
      "hashtags are 1 or 2 hashtags separated by spaces, never more than 2.",
      "The pinned comment is the first reply to the post, at most 280 characters.",
    ],
    limits: [
      { part: "caption", unit: "chars", max: 280 },
      { part: "hashtags", unit: "tags", min: 0, max: 2 },
      { part: "pinned_comment", unit: "chars", max: 280 },
    ],
  },
  youtube: {
    name: "YouTube",
    kind: "social",
    audience: "People searching for an answer who will watch longer when the value is clear from the start.",
    tone: "Clear and useful, with titles written the way people search.",
    formats: ["Short (up to 60 seconds)", "long video"],
    parts: ["title", "caption", "hashtags", "script", "pinned_comment"],
    neutral: SOCIAL,
    pinned: true,
    rules: [
      "title is the video title, at most 100 characters.",
      "caption is the video description, at most 5,000 characters, the most important lines first.",
      "hashtags is the video's tags: 3 to 8 search terms separated by commas, without #.",
      "script is the full script of a Short, or the outline of a long video with a timestamp on each line.",
    ],
    limits: [
      { part: "title", unit: "chars", max: 100 },
      { part: "caption", unit: "chars", max: 5000 },
      { part: "hashtags", unit: "tags", min: 3, max: 8 },
    ],
  },
  blog: {
    name: "Blog",
    kind: "blog",
    audience: "People who search for an answer and readers who want depth before they trust a business.",
    tone: "Clear, well structured and search-friendly, in the brand's own voice.",
    formats: ["guide", "how-to", "list", "opinion", "case-style explainer (no invented clients)"],
    parts: ["title", "meta_description", "slug", "focus_keyword", "body"],
    neutral: ["category", "pillar", "format", "cta"],
    pinned: false,
    rules: [
      "title contains the focus keyword.",
      "meta_description is the search result's summary, at most 160 characters.",
      "slug is lowercase Latin words joined by hyphens, in every language.",
      "focus_keyword is the one phrase the article should rank for.",
      "body is the article in Markdown: an opening paragraph that uses the focus keyword, at least 3 '## ' headings, '### ' where it helps, and a closing call to action. Do not repeat the title in it.",
    ],
    limits: [{ part: "meta_description", unit: "chars", max: 160 }],
  },
};

export const channelGuide = (c: Channel): ChannelGuide => ({ key: c, ...GUIDES[c] });

export const isChannel = (v: unknown): v is Channel => (CHANNELS as readonly unknown[]).includes(v);

// The guide as the agents read it.
export function guideText(channel: Channel): string {
  const g = GUIDES[channel];
  return [g.name, `Audience: ${g.audience}`, `Tone: ${g.tone}`, `Formats: ${g.formats.join(", ")}`, `Each post has: ${g.parts.join(", ")}`, ...g.rules.map((r) => `- ${r}`)].join("\n");
}

const NUMBERED = /^\s*\p{Nd}{1,2}\s*[/)]/u;

// The posts of a thread, the scenes of a script or the snaps of a story; any other part is one piece.
export function partPieces(channel: string | undefined, part: string, value: string): string[] {
  const lines = part === "script" || (channel === "snapchat" && part === "on_screen");
  if (!lines && !(channel === "x" && part === "caption")) return [value];
  // A thread's posts are set apart by blank lines; a writer who numbered them may have left none.
  const by = lines ? /\n+/ : NUMBERED.test(value) ? /\n\s*\n|\n(?=\s*\p{Nd}{1,2}\s*[/)])/u : /\n\s*\n/;
  return value.split(by).map((p) => p.trim()).filter(Boolean);
}

const HASHTAG = /#[^\s#,،]+/g;
const hashtags = (value: string) => value.match(HASHTAG) ?? [];

const LANGUAGES = ["ar", "en"] as const;

const text = (entry: Record<string, unknown>, field: string) => {
  const v = entry[field];
  return typeof v === "string" ? v.trim() : "";
};

// Words as a reader counts them: Markdown marks on their own are not words.
const wordCount = (s: string) => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function measure(value: string, limit: Limit, channel: Channel): number {
  if (limit.unit === "words") return wordCount(value);
  if (limit.unit === "chars") return [...value].length;
  // YouTube's tags are a comma list; everywhere else a tag starts with #.
  if (channel === "youtube") return value.split(/[,،\n]/).filter((t) => t.trim()).length;
  return hashtags(value).length;
}

// The pieces of a filled part that one limit applies to.
function limitedPieces(channel: Channel, limit: Limit, language: (typeof LANGUAGES)[number], entry: Record<string, unknown>): string[] {
  const value = text(entry, `${limit.part}_${language}`);
  if (!value) return [];
  const pieces = partPieces(channel, limit.part, value);
  // X counts the hashtags too: those not already written go out with the last post.
  if (channel === "x" && limit.part === "caption") {
    const written = new Set(hashtags(value).map((t) => t.toLowerCase()));
    const added = hashtags(text(entry, `hashtags_${language}`)).filter((t) => !written.has(t.toLowerCase()));
    if (added.length) pieces.push([pieces.pop(), ...added].join(" "));
  }
  return pieces;
}

const issue = (field: string, got: number, limit: Limit): LimitIssue => ({ field, got, ...(limit.min ? { min: limit.min } : {}), max: limit.max, unit: limit.unit });

// The parts that break the channel's limits. Only what is filled is looked at.
export function limitIssues(channel: Channel, entry: Record<string, unknown>): LimitIssue[] {
  const out: LimitIssue[] = [];
  for (const limit of GUIDES[channel].limits)
    for (const language of LANGUAGES)
      for (const piece of limitedPieces(channel, limit, language, entry)) {
        const got = measure(piece, limit, channel);
        if (got > limit.max || (limit.min !== undefined && got < limit.min)) out.push(issue(`${limit.part}_${language}`, got, limit));
      }
  return out;
}

// What an editor counts as it is typed: every limited part, with its longest piece (0 when empty).
export function limitCounts(channel: Channel, entry: Record<string, unknown>): (LimitIssue & { pieces: number })[] {
  return GUIDES[channel].limits.flatMap((limit) =>
    LANGUAGES.map((language) => {
      const pieces = limitedPieces(channel, limit, language, entry);
      const got = Math.max(0, ...pieces.map((p) => measure(p, limit, channel)));
      return { ...issue(`${limit.part}_${language}`, got, limit), pieces: pieces.length };
    }),
  );
}

const LENGTH_SLACK = 0.2;
const MIN_HEADINGS = 3;

// What is wrong with a written article, in words the writer can act on. Empty parts are reported by
// the calendar's own check, so they are passed over here.
export function articleIssues(entry: Record<string, unknown>, language: "ar" | "en", words: number): string[] {
  const out: string[] = [];
  const body = text(entry, `body_${language}`);
  const keyword = text(entry, `focus_keyword_${language}`).toLowerCase();
  const title = text(entry, `title_${language}`);
  if (body) {
    const count = wordCount(body);
    const low = Math.round(words * (1 - LENGTH_SLACK));
    const high = Math.round(words * (1 + LENGTH_SLACK));
    if (count < low || count > high) out.push(`body_${language} is ${count} words; write about ${words} (${low} to ${high})`);
    if (body.split("\n").filter((l) => l.startsWith("## ")).length < MIN_HEADINGS)
      out.push(`body_${language} needs at least ${MIN_HEADINGS} '## ' headings`);
  }
  if (keyword) {
    if (title && !title.toLowerCase().includes(keyword)) out.push(`title_${language} must contain the focus keyword "${keyword}"`);
    const first = body.split(/\n\s*\n/).find((p) => p.trim() && !p.trim().startsWith("#"));
    if (first && !first.toLowerCase().includes(keyword)) out.push(`body_${language}: use the focus keyword "${keyword}" in the first paragraph`);
  }
  return out;
}

export type EntryPart = { field: string; part: Part | NeutralPart | LegacyPart; language: "ar" | "en" | null };

const LEGACY_PARTS = ["on_screen", "caption_social", "caption_linkedin", "hashtags", "pinned_comment"] as const;
// Shown after the written parts. Category, pillar and format head a post, so they are not repeated.
const TRAILING: NeutralPart[] = ["cta", "sound", "visual_direction", "image_prompt", "aspect_ratio"];

// The filled parts of a calendar entry, in the order its channel shows them.
export function entryParts(entry: Record<string, unknown>): EntryPart[] {
  const bound: readonly (Part | LegacyPart)[] = isChannel(entry.channel_key) ? GUIDES[entry.channel_key].parts : LEGACY_PARTS;
  const all: EntryPart[] = [
    ...bound.flatMap((part) => LANGUAGES.map((language) => ({ field: `${part}_${language}`, part, language }))),
    ...TRAILING.map((part) => ({ field: part, part, language: null })),
  ];
  return all.filter((p) => text(entry, p.field));
}
