import { reportData } from "@/lib/ai/schemas";
import { budgetGaps, type PlanBudget } from "./budget";
import { chartKey } from "./chart-shape";
import type { ReportData } from "./model";

// How much visual content a report is expected to carry, so a deliverable is never just walls of
// text. Specialists must come back with figures and something to draw; consolidation fills any gap
// in the final report from what the specialists produced.

export type Need = { metrics: number; charts: number; roadmap?: number; activities?: number; calendar?: number };

// Per deliverable type (spec 7.6: tiles and charts on top, then the roadmap or the calendar).
export const NEEDS: Record<string, Need> = {
  lead_gen_90: { metrics: 6, charts: 3, roadmap: 3, activities: 10 },
  go_to_market: { metrics: 6, charts: 3, roadmap: 3, activities: 10 },
  paid_ads: { metrics: 6, charts: 3, roadmap: 2, activities: 10 },
  sales_plan: { metrics: 6, charts: 3, roadmap: 3, activities: 10 },
  // A kit, not a plan.
  sales_enablement: { metrics: 3, charts: 1, roadmap: 2, activities: 5 },
  business_development: { metrics: 6, charts: 3, roadmap: 3, activities: 10 },
  content_calendar: { metrics: 2, charts: 1, calendar: 8 },
};

const MAX_METRICS = 8;
const MAX_ACTIVITIES = 30;
const NEVER_INVENT = `Never invent a figure to reach these numbers: a figure without evidence has value null, origin "unknown" and what is needed.`;
const MAX_CHARTS = 4;

// What a specialist's own answer must contain. Returns the reasons it falls short (empty: fine).
export function specialistGaps(data: unknown): string[] {
  const p = reportData.safeParse((data as { data?: unknown } | null)?.data);
  if (!p.success) return [];
  const d = p.data;
  const out: string[] = [];
  if (d.metrics.length < 2) out.push(`give at least 2 metrics (you gave ${d.metrics.length}); each with a value, or origin "unknown" and what is needed`);
  if (d.charts.length < 1 && d.roadmap.length < 2 && d.calendar.length < 4)
    out.push("add at least one chart (funnel, bar, stacked_bar, line, donut or table) with real numbers, or a roadmap of 2 or more items, or a calendar of 4 or more entries");
  return out;
}

export function reportGaps(typeKey: string, d: ReportData): string[] {
  const need = NEEDS[typeKey];
  if (!need) return [];
  const out: string[] = [];
  if (d.metrics.length < need.metrics) out.push(`${d.metrics.length} of ${need.metrics} headline metrics`);
  if (d.charts.length < need.charts) out.push(`${d.charts.length} of ${need.charts} charts`);
  if (need.roadmap && d.roadmap.length < need.roadmap) out.push(`${d.roadmap.length} of ${need.roadmap} roadmap items`);
  if (need.activities && d.activities.length < need.activities) out.push(`${d.activities.length} of ${need.activities} activities`);
  if (need.calendar && d.calendar.length < need.calendar) out.push(`${d.calendar.length} of ${need.calendar} calendar entries`);
  return out;
}

// What the final writer is told before it starts. Nothing for a calendar or a custom request.
export function mustCarry(typeKey: string, budget: PlanBudget | null): string {
  const need = NEEDS[typeKey];
  if (!need?.activities) return "";
  return [
    `At least ${need.metrics} metrics, ${need.charts} charts, ${need.roadmap ?? 0} roadmap items and ${need.activities} activities.`,
    ...(budget ? [`Budget for the whole plan: ${budget.value} ${budget.currency}. The activities' costs together must fit it.`] : []),
    NEVER_INVENT,
  ].join("\n");
}

// Why the final writer's answer goes back to it (empty: fine). Figures and charts are counted as the
// reader will see them, after the specialists' are added; the activities must be the writer's own one
// list, because theirs may repeat each other's work and its cost.
export function writerGaps(typeKey: string, answer: unknown, specialists: unknown[], budget: PlanBudget | null): string[] {
  const own = reportData.safeParse((answer as { data?: unknown } | null)?.data);
  if (!NEEDS[typeKey]?.activities || !own.success) return [];
  const { data } = fillFromSpecialists(typeKey, { narrative: "", data: own.data }, specialists);
  const counts = reportGaps(typeKey, { ...data, activities: own.data.activities }).map((g) => `the report has only ${g}`);
  return [...counts, ...(counts.length ? [NEVER_INVENT] : []), ...budgetGaps(typeKey, own.data.activities, budget)];
}

const key = (s: string) => s.trim().toLowerCase();

// Fills what the consolidation left out from the specialists' data (never replacing what it wrote):
// more figures and charts up to a sensible number, and the roadmap or calendar when it has none.
export function fillFromSpecialists(
  typeKey: string,
  consolidated: { narrative: string; data: unknown },
  specialists: unknown[],
  budget: PlanBudget | null = null,
): { narrative: string; data: ReportData } {
  const base = reportData.safeParse(consolidated.data);
  const d: ReportData = { ...(base.success ? base.data : reportData.parse({})), budget };
  const sources = specialists
    .map((s) => reportData.safeParse((s as { data?: unknown } | null)?.data))
    .flatMap((p) => (p.success ? [p.data] : []));
  const need = NEEDS[typeKey];
  if (!need) return { narrative: consolidated.narrative, data: d };

  const metrics = [...d.metrics];
  const seenM = new Set(metrics.map((m) => key(m.label)));
  for (const s of sources)
    for (const m of s.metrics) {
      if (metrics.length >= MAX_METRICS) break;
      if (!seenM.has(key(m.label))) {
        seenM.add(key(m.label));
        metrics.push(m);
      }
    }
  const charts = [...d.charts];
  const ckey = (c: ReportData["charts"][number]) => `${c.type}:${chartKey(c.title)}`;
  const seenC = new Set(charts.map(ckey));
  for (const s of sources)
    for (const c of s.charts) {
      if (charts.length >= MAX_CHARTS) break;
      if (!seenC.has(ckey(c))) {
        seenC.add(ckey(c));
        charts.push(c);
      }
    }
  let roadmap = d.roadmap;
  if (need.roadmap && roadmap.length < need.roadmap) roadmap = sources.flatMap((s) => s.roadmap).slice(0, 24);
  if (roadmap.length < d.roadmap.length) roadmap = d.roadmap;
  let activities = d.activities;
  if (need.activities && activities.length < need.activities) {
    const seen = new Set<string>();
    const theirs = sources.flatMap((s) => s.activities).filter((a) => !seen.has(key(a.activity)) && seen.add(key(a.activity)));
    if (theirs.length > activities.length) activities = theirs.slice(0, MAX_ACTIVITIES);
  }
  let calendar = d.calendar;
  if (need.calendar && calendar.length < need.calendar) calendar = sources.flatMap((s) => s.calendar).slice(0, 60);
  if (calendar.length < d.calendar.length) calendar = d.calendar;
  const union = (a: string[], pick: (x: (typeof sources)[number]) => string[]) => [...new Set([...a, ...sources.flatMap(pick)])];
  return {
    narrative: consolidated.narrative,
    data: {
      metrics,
      charts,
      roadmap,
      activities,
      calendar,
      risks: union(d.risks, (x) => x.risks),
      assumptions: union(d.assumptions, (x) => x.assumptions),
      data_gaps: union(d.data_gaps, (x) => x.data_gaps),
      budget,
    },
  };
}
