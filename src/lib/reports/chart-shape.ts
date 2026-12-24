// Pure helpers that tidy a model's chart before it is drawn, plus the axis and label maths the
// charts share. Nothing here invents a number: it only re-arranges and rounds what is there.
import type { ReportChart, ReportData } from "./model";
import { sharePercents } from "./geometry";

type Series = ReportChart["series"][number];

// Least trusted first: when figures with different origins are merged, the result wears the
// weakest tag, never a stronger one than the data deserves.
const TRUST: Series["origin"][] = ["unknown", "assumption", "benchmark", "target", "edited", "client_data"];

// Models often write one series per category with a single point each ("Meta", "TikTok"...), which
// draws as a pile of bars that all carry the same label. Turn that into one series whose points are
// the categories. Real comparisons (several points per series) are left alone.
export function normalizeChart(chart: ReportChart): ReportChart {
  const mergeable = chart.type === "bar" || chart.type === "stacked_bar" || chart.type === "donut" || chart.type === "funnel";
  if (!mergeable || chart.series.length < 2) return chart;
  if (!chart.series.every((s) => s.points.length === 1)) return chart;
  const labels = new Set(chart.series.map((s) => s.points[0].label));
  const origin = chart.series
    .map((s) => s.origin)
    .reduce((weakest, o) => (TRUST.indexOf(o) < TRUST.indexOf(weakest) ? o : weakest));
  return {
    ...chart,
    type: chart.type === "stacked_bar" ? "bar" : chart.type,
    series: [
      {
        name: labels.size === 1 ? chart.series[0].points[0].label : chart.title,
        origin,
        points: chart.series.map((s) => ({ label: s.name, value: s.points[0].value })),
      },
    ],
  };
}

// Same chart written twice, e.g. "Spend split (Total 50k)" and "Spend split".
export function chartKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function dedupeCharts(charts: ReportChart[]): ReportChart[] {
  const seen = new Set<string>();
  return charts.filter((c) => {
    const k = `${c.type}:${chartKey(c.title)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const STEPS = [1, 2, 2.5, 3, 4, 5, 6, 8, 10];

// The top of an axis: the next friendly number at or above the largest value.
export function niceMax(max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 1;
  const exp = 10 ** Math.floor(Math.log10(max));
  const f = max / exp;
  const step = STEPS.find((s) => s >= f - 1e-9) ?? 10;
  return Math.round(step * exp * 1e9) / 1e9;
}

export function axisTicks(top: number, count: number): number[] {
  return Array.from({ length: count + 1 }, (_, i) => Math.round(((top * i) / count) * 1e9) / 1e9);
}

// For a funnel: the share of the previous stage that made it to this one, in percent.
export function stepRates(values: (number | null)[]): (number | null)[] {
  return values.map((v, i) => {
    const prev = values[i - 1];
    if (i === 0 || v == null || prev == null || prev <= 0) return null;
    return Math.round((v / prev) * 1000) / 10;
  });
}

export type DonutLabel = { x: number; y: number; pct: number } | null;

// Where to print the percentage on each ring segment (in a 100 by 100 box, ring radius r).
// Segments under 6% are too thin for a label and get none.
export function donutLabels(values: (number | null)[], r: number): DonutLabel[] {
  const shares = sharePercents(values);
  let used = 0;
  return shares.map((pct) => {
    const mid = (used + pct / 2) / 100;
    used += pct;
    if (pct < 6) return null;
    const a = mid * 2 * Math.PI - Math.PI / 2;
    return {
      x: Math.round((50 + r * Math.cos(a)) * 10) / 10,
      y: Math.round((50 + r * Math.sin(a)) * 10) / 10,
      pct,
    };
  });
}

// Roadmap in the order the work happens; ties keep the order the model wrote them in.
export function sortRoadmap(items: ReportData["roadmap"]): ReportData["roadmap"] {
  return items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => a.it.start_week - b.it.start_week || a.it.end_week - b.it.end_week || a.i - b.i)
    .map((x) => x.it);
}

// Activities in the order the work starts, for reading; edits keep the saved order.
export const sortActivities = (items: ReportData["activities"]): ReportData["activities"] =>
  [...items].sort((a, b) => a.start_week - b.start_week || a.end_week - b.end_week);
