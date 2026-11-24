import { describe, expect, it } from "vitest";
import {
  axisTicks,
  chartKey,
  dedupeCharts,
  donutLabels,
  niceMax,
  normalizeChart,
  sortRoadmap,
  stepRates,
} from "@/lib/reports/chart-shape";
import type { ReportChart } from "@/lib/reports/model";

const point = (label: string, value: number | null) => ({ label, value });
const series = (name: string, points: ReturnType<typeof point>[], origin = "target") => ({ name, origin, points });
const chart = (type: string, title: string, s: ReturnType<typeof series>[]) => ({ type, title, series: s }) as unknown as ReportChart;

describe("normalizeChart", () => {
  it("turns one series per category (each with a single point) into one series of categories", () => {
    const c = chart("bar", "Spend", [
      series("Meta", [point("Spend", 22000)]),
      series("TikTok", [point("Spend", 20000)]),
      series("SEO", [point("Spend", 1000)]),
    ]);
    const n = normalizeChart(c);
    expect(n.series).toHaveLength(1);
    expect(n.series[0].points).toEqual([point("Meta", 22000), point("TikTok", 20000), point("SEO", 1000)]);
    expect(n.series[0].name).toBe("Spend");
  });

  it("keeps the least trusted origin when the merged series disagree", () => {
    const c = chart("donut", "Split", [
      series("A", [point("x", 1)], "client_data"),
      series("B", [point("x", 2)], "assumption"),
    ]);
    expect(normalizeChart(c).series[0].origin).toBe("assumption");
  });

  it("leaves a proper comparison (several points per series) alone", () => {
    const c = chart("bar", "Baseline vs target", [
      series("Baseline", [point("Leads", 10), point("Bookings", 4)]),
      series("Target", [point("Leads", 20), point("Bookings", 9)]),
    ]);
    expect(normalizeChart(c)).toBe(c);
  });

  it("does not touch lines, tables or a single series", () => {
    const one = chart("bar", "One", [series("A", [point("x", 1)])]);
    expect(normalizeChart(one)).toBe(one);
    const line = chart("line", "Trend", [series("A", [point("w1", 1)]), series("B", [point("w1", 2)])]);
    expect(normalizeChart(line)).toBe(line);
  });
});

describe("dedupeCharts", () => {
  it("drops a chart whose title only differs by a bracketed note, case or spacing", () => {
    const a = chart("bar", "Channel Spend Allocation (Total 50k EGP)", [series("s", [point("a", 1)])]);
    const b = chart("bar", "channel spend  allocation", [series("s", [point("a", 1)])]);
    const c = chart("donut", "Channel Spend Allocation", [series("s", [point("a", 1)])]);
    expect(dedupeCharts([a, b, c])).toEqual([a, c]);
  });
  it("chartKey ignores brackets and punctuation", () => {
    expect(chartKey("Funnel: Baseline vs Target (12 months)")).toBe(chartKey("funnel baseline vs target"));
  });
});

describe("axis helpers", () => {
  it("rounds the top of an axis up to a friendly number", () => {
    expect(niceMax(22000)).toBe(25000);
    expect(niceMax(7)).toBe(8);
    expect(niceMax(0)).toBe(1);
    expect(niceMax(100)).toBe(100);
    expect(niceMax(0.42)).toBe(0.5);
  });
  it("gives evenly spaced ticks from zero", () => {
    expect(axisTicks(100, 4)).toEqual([0, 25, 50, 75, 100]);
  });
});

describe("stepRates", () => {
  it("is the share of the previous stage that reached the next one", () => {
    expect(stepRates([12000, 360, 36])).toEqual([null, 3, 10]);
    expect(stepRates([0, 5])).toEqual([null, null]);
    expect(stepRates([100, null, 5])).toEqual([null, null, null]);
  });
});

describe("donutLabels", () => {
  it("places a label in the middle of each big enough arc and skips thin ones", () => {
    const l = donutLabels([50, 50, 1], 40);
    expect(l).toHaveLength(3);
    expect(l[0]).toMatchObject({ pct: 49.5 });
    expect(l[0]!.x).toBeGreaterThan(50); // the first half starts at 12 o'clock, so its middle is on the right
    expect(l[2]).toBeNull();
  });
});

describe("sortRoadmap", () => {
  const step = (item: string, s: number, e: number) => ({ workstream: "w", item, start_week: s, end_week: e, owner: "o", depends_on: null });
  it("orders by start, then end, keeping the original order for ties", () => {
    const sorted = sortRoadmap([step("c", 3, 4), step("a", 1, 5), step("b", 1, 2), step("d", 1, 2)]);
    expect(sorted.map((x) => x.item)).toEqual(["b", "d", "a", "c"]);
  });
});
