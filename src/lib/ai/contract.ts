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
  digest: `Output contract. Reply with exactly one JSON object and nothing else:
{ "facts": [{ "text": string, "source": { "page": number|null, "sheet": string|null, "column": string|null, "url": string|null } }] }
Every fact must come from the provided text and carry its source location. Add nothing that is not in the text.`,
};

export const LANGUAGE_RULE: Record<OutputLanguage, string> = {
  en: "Output language: write all prose in clear, professional English.",
  ar: "Output language: write all prose (narrative, summaries, task and issue text) in marketing-grade Modern Standard Arabic. Keep brand names, product names and platform names (for example Meta, Google Ads, TikTok) in their original form. JSON keys and enum values stay exactly as specified, in English.",
};

export function buildSystemPrompt(o: { body: string; kind: AgentKind; language: OutputLanguage }): string {
  return `${o.body.trim()}\n\n${OUTPUT_CONTRACT[o.kind]}\n\n${LANGUAGE_RULE[o.language]}`;
}
