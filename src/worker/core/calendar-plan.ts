// The plan of a content calendar whose questions were answered. The answers say what to make, so no
// Director is paid to decide it: the content specialist gives each date a topic, and any agent the
// person asked for adds its part.
import type { CalendarSpec } from "@/lib/reports/calendar-options";
import { channelGuide } from "@/lib/reports/channels";
import type { PlanInput } from "./plan";

// `review` is kept with the plan so the run's diagram and progress know there is no check to wait for.
export type CalendarRunPlan = PlanInput & { review: boolean };

const PLANNER = "content_social";

export const languageName = (l: CalendarSpec["language"]) => (l === "both" ? "Arabic and English" : l === "ar" ? "Arabic" : "English");

// Null when the content specialist is not available.
export function calendarPlan(spec: CalendarSpec, requested: string[], active: string[]): CalendarRunPlan | null {
  if (!active.includes(PLANNER)) return null;
  const { count, channelName: channels } = spec;
  const guide = spec.channel ? channelGuide(spec.channel) : null;
  const article = guide?.kind === "blog";
  const noun = article ? "articles" : "posts";
  const language = languageName(spec.language);
  const each = !guide
    ? "give each entry a format that suits it and a specific topic of at most 15 words. Do not write captions."
    : article
      ? `choose each format from: ${guide.formats.join(", ")}. Give each entry a working title and its focus keyword as the topic. Do not write the articles.`
      : `choose each format from: ${guide.formats.join(", ")}. Give each entry a specific topic of at most 15 words, written for the channel's audience. Do not write captions.`;
  const step = (agent: string, task: string) => ({ agent, task, depends_on: [], rationale: "Chosen for this calendar" });
  const extras = [...new Set(requested)].filter((a) => a !== PLANNER && active.includes(a));
  return {
    objective: `A content calendar of ${count} ${noun} for ${channels}, in ${language}.`,
    gaps: [],
    assumptions: [],
    questions: [],
    steps: [
      step(
        PLANNER,
        `Plan exactly ${count} ${noun} for ${channels}, to be written in ${language}. Give one "calendar" entry for each of these dates, in this order and no others: ${spec.dates.join(", ")}. Set "channel" to "${channels}", and ${each} Keep the narrative short: the pillars, the mix and how the ${noun} build on each other.`,
      ),
      ...extras.map((a) => step(a, `Add your specialty to this content calendar of ${count} ${noun} for ${channels}. Be brief.`)),
    ],
    omissions: [],
    review: spec.review,
  };
}
