// The plan of a content calendar whose questions were answered. The answers say what to make, so no
// Director is paid to decide it: the content specialist gives each date a topic, and any agent the
// person asked for adds its part.
import { channelName, postCount, scheduleDates, type CalendarOptions } from "@/lib/reports/calendar-options";
import type { PlanInput } from "./plan";

// `review` is kept with the plan so the run's diagram and progress know there is no check to wait for.
export type CalendarRunPlan = PlanInput & { review: boolean };

const PLANNER = "content_social";

// Null when the content specialist is not available.
export function calendarPlan(options: CalendarOptions, requested: string[], active: string[], today: string): CalendarRunPlan | null {
  if (!active.includes(PLANNER)) return null;
  const count = postCount(options);
  const channels = channelName(options);
  const language = options.language === "both" ? "Arabic and English" : options.language === "ar" ? "Arabic" : "English";
  const step = (agent: string, task: string) => ({ agent, task, depends_on: [], rationale: "Chosen for this calendar" });
  const extras = [...new Set(requested)].filter((a) => a !== PLANNER && active.includes(a));
  return {
    objective: `A content calendar of ${count} posts for ${channels}, in ${language}.`,
    gaps: [],
    assumptions: [],
    questions: [],
    steps: [
      step(
        PLANNER,
        `Plan exactly ${count} posts for ${channels}, to be written in ${language}. Give one "calendar" entry for each of these dates, in this order and no others: ${scheduleDates(options, today).join(", ")}. Set "channel" to "${channels}", and give each entry a format that suits it and a specific topic of at most 15 words. Do not write captions. Keep the narrative short: the pillars, the mix and how the posts build on each other.`,
      ),
      ...extras.map((a) => step(a, `Add your specialty to this content calendar of ${count} posts for ${channels}. Be brief.`)),
    ],
    omissions: [],
    review: options.review,
  };
}
