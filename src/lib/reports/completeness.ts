import { reportData } from "@/lib/ai/schemas";
import { chartKey } from "./chart-shape";
import type { ReportData } from "./model";

// How much visual content a report is expected to carry, so a deliverable is never just walls of
// text. Specialists must come back with figures and something to draw; consolidation fills any gap
// in the final report from what the specialists produced.

export type Need = { metrics: number; charts: number; roadmap?: number; calendar?: number };

// Per deliverable type (spec 7.6: tiles and charts on top, then the roadmap or the calendar).
export const NEEDS: Record<string, Need> = {
  lead_gen_90: { metrics: 3, charts: 2, roadmap: 3 },
  go_to_market: { metrics: 3, charts: 2, roadmap: 3 },
  paid_ads: { metrics: 3, charts: 2, roadmap: 2 },
  sales_plan: { metrics: 3, charts: 2, roadmap: 3 },
  sales_enablement: { metrics: 2, charts: 1, roadmap: 2 },
  business_development: { metrics: 3, charts: 2, roadmap: 3 },
  content_calendar: { metrics: 2, charts: 1, calendar: 8 },
};

const MAX_TILES = 6;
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
  if (need.calendar && d.calendar.length < need.calendar) out.push(`${d.calendar.length} of ${need.calendar} calendar entries`);
  return out;
}

const key = (s: string) => s.trim().toLowerCase();

// Fills what the consolidation left out from the specialists' data (never replacing what it wrote):
// more figures and charts up to a sensible number, and the roadmap or calendar when it has none.
export function fillFromSpecialists(
  typeKey: string,
  consolidated: { narrative: string; data: unknown },
  specialists: unknown[],
): { narrative: string; data: ReportData } {
  const base = reportData.safeParse(consolidated.data);
  const d: ReportData = base.success ? base.data : reportData.parse({});
  const sources = specialists
    .map((s) => reportData.safeParse((s as { data?: unknown } | null)?.data))
    .flatMap((p) => (p.success ? [p.data] : []));
  const need = NEEDS[typeKey];
  if (!need) return { narrative: consolidated.narrative, data: d };

  const metrics = [...d.metrics];
  const seenM = new Set(metrics.map((m) => key(m.label)));
  for (const s of sources)
    for (const m of s.metrics) {
      if (metrics.length >= MAX_TILES) break;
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
  let calendar = d.calendar;
  if (need.calendar && calendar.length < need.calendar) calendar = sources.flatMap((s) => s.calendar).slice(0, 60);
  if (calendar.length < d.calendar.length) calendar = d.calendar;
  const union = (a: string[], pick: (x: ReportData) => string[]) => [...new Set([...a, ...sources.flatMap(pick)])];
  return {
    narrative: consolidated.narrative,
    data: {
      metrics,
      charts,
      roadmap,
      calendar,
      risks: union(d.risks, (x) => x.risks),
      assumptions: union(d.assumptions, (x) => x.assumptions),
      data_gaps: union(d.data_gaps, (x) => x.data_gaps),
    },
  };
}
