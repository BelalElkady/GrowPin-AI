import type { AgentKind } from "./schemas";

export type OutputLanguage = "en" | "ar";

const EVIDENCE = `Evidence rules (always apply):
- Use only facts present in the input. Never claim to have read an ad account, a website page, a document or a file that is not in the input.
- Every number carries an origin: "client_data" (appears in the client's own data), "target" (a goal), "assumption" (a stated guess), "benchmark" (name its basis in the rationale) or "unknown".
- When you cannot ground a number, use origin "unknown" with value null and say in "needs" what data would resolve it. Never invent a number.`;

const METRIC_FIELDS = `metric = { label, value (number or null), unit, period, origin, source: { kind: "profile"|"document"|"data_file"|"website"|"none", ref }, rationale (required for target, assumption, benchmark), needs (required for unknown) }`;
const REPORT_DATA = `"data": { "metrics": [metric], "charts": [{ "type": "funnel"|"bar"|"stacked_bar"|"line"|"donut"|"table", "title", "series": [{ "name", "origin", "points": [{ "label", "value" }] }] }], "roadmap": [{ "workstream", "item", "start_week" (1-52), "end_week", "owner", "depends_on" }], "calendar": [{ "date" (YYYY-MM-DD), "channel", "format", "topic" }], "risks": [string], "assumptions": [string], "data_gaps": [string] }`;

export const OUTPUT_CONTRACT: Record<AgentKind, string> = {
  specialist: `Output contract. Reply with exactly one JSON object and nothing else:
{ "narrative": "<your Markdown narrative>", ${REPORT_DATA} }
where ${METRIC_FIELDS}.
${EVIDENCE}`,
  consolidator: `Output contract. Reply with exactly one JSON object and nothing else:
{ "narrative": "<the integration narrative in Markdown; never reproduce the specialists' sections>", ${REPORT_DATA} }
where ${METRIC_FIELDS}.
${EVIDENCE}`,
  planner: `Output contract. Reply with exactly one JSON object and nothing else:
{ "objective": string, "gaps": [string], "assumptions": [string], "questions": [string], "steps": [{ "agent": "<an agent key from the provided list>", "task": string, "depends_on": ["<agent keys>"], "rationale": string }], "omissions": [{ "agent": string, "reason": string }] }
Use only agent keys from the provided list. Dependencies must not form a cycle.
${EVIDENCE}`,
  qa: `Output contract. Reply with exactly one JSON object and nothing else:
{ "verdict": "pass"|"needs_revision"|"blocked", "summary": string, "issues": [{ "severity": "critical"|"major"|"minor", "location": string, "problem": string, "fix": string }], "number_checks": [{ "label": string, "claimed_origin": string, "verified": boolean, "note": string }] }
${EVIDENCE}`,
  calendar: `Output contract. Reply with exactly one JSON object and nothing else:
{ "posts": [{ "ref": integer (the post's number in POSTS TO WRITE), "category": "engagement"|"lead_generation", "pillar", "format", "idea", "on_screen_ar", "on_screen_en", "caption_social_ar", "caption_social_en", "caption_linkedin_ar", "caption_linkedin_en", "cta", "hashtags_ar", "hashtags_en", "pinned_comment_ar", "visual_direction", "image_prompt", "aspect_ratio" }] }
Answer every post in POSTS TO WRITE, once each, and no others. Every field is a single string and none is empty, except "pinned_comment_ar" on engagement posts, which is "".
"on_screen_ar" and "on_screen_en" are 5 to 10 words. "hashtags_ar" and "hashtags_en" are 5 to 8 hashtags separated by spaces. "cta" is "<Arabic> / <English>". "image_prompt" is English and asks for no text in the image.
Use only facts present in the input. Never invent testimonials, results, statistics, prices, discounts or offers.`,
  digest: `Output contract. Reply with exactly one JSON object and nothing else:
{ "facts": [{ "text": string, "source": { "page": number|null, "sheet": string|null, "column": string|null, "url": string|null } }] }
Every fact must come from the provided text and carry its source location. Add nothing that is not in the text.`,
};

export const LANGUAGE_RULE: Record<OutputLanguage, string> = {
  en: "Output language: write all prose in clear, professional English.",
  ar: "Output language: write all prose (narrative, summaries, task and issue text) in marketing-grade Modern Standard Arabic. Keep brand names, product names and platform names (for example Meta, Google Ads, TikTok) in their original form. JSON keys and enum values stay exactly as specified, in English.",
};

// Posts are written in both languages whatever the report's language; only the working notes follow it.
const POST_LANGUAGES = `Output language: fields ending "_ar" are written in Arabic, as a native copywriter of the client's market would (Egyptian Arabic for Egypt, Gulf Arabic for the GCC, Modern Standard Arabic when the market is unknown), not translated word for word. Keep brand, product and platform names in their original form. Fields ending "_en" are written in English. JSON keys and enum values stay exactly as specified, in English.`;
export const CALENDAR_LANGUAGE_RULE: Record<OutputLanguage, string> = {
  en: `${POST_LANGUAGES} Write "pillar", "format", "idea", "visual_direction" and "aspect_ratio" in English.`,
  ar: `${POST_LANGUAGES} Write "pillar", "idea" and "visual_direction" in Arabic, and "format" and "aspect_ratio" with their usual English platform terms.`,
};

export function buildSystemPrompt(o: { body: string; kind: AgentKind; language: OutputLanguage }): string {
  const language = (o.kind === "calendar" ? CALENDAR_LANGUAGE_RULE : LANGUAGE_RULE)[o.language];
  return `${o.body.trim()}\n\n${OUTPUT_CONTRACT[o.kind]}\n\n${language}`;
}
