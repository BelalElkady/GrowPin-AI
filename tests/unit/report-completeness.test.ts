import { describe, expect, it } from "vitest";
import { fillFromSpecialists, reportGaps, specialistGaps } from "@/lib/reports/completeness";

const metric = (label: string, value = 1) => ({ label, value, unit: null, period: null, origin: "target", source: { kind: "none", ref: null }, rationale: "r", needs: null });
const chart = (title: string) => ({ type: "bar", title, series: [{ name: "s", origin: "target", points: [{ label: "a", value: 1 }, { label: "b", value: 2 }] }] });
const item = (n: number) => ({ workstream: "w", item: `i${n}`, start_week: n, end_week: n + 1, owner: "o", depends_on: null });
const day = (n: number) => ({ date: `2026-12-${String(n).padStart(2, "0")}`, channel: "IG", format: "Reel", topic: `t${n}` });
const data = (o: Record<string, unknown> = {}) => ({ metrics: [], charts: [], roadmap: [], calendar: [], risks: [], assumptions: [], data_gaps: [], ...o });
const out = (o: Record<string, unknown>) => ({ narrative: "n", data: data(o) });

describe("specialistGaps", () => {
  it("asks for figures and something to draw", () => {
    expect(specialistGaps(out({}))).toHaveLength(2);
    expect(specialistGaps(out({ metrics: [metric("a"), metric("b")] }))).toHaveLength(1);
  });
  it("is satisfied by two figures and a chart, a roadmap or a calendar", () => {
    const m = [metric("a"), metric("b")];
    expect(specialistGaps(out({ metrics: m, charts: [chart("c")] }))).toEqual([]);
    expect(specialistGaps(out({ metrics: m, roadmap: [item(1), item(2)] }))).toEqual([]);
    expect(specialistGaps(out({ metrics: m, calendar: [day(1), day(2), day(3), day(4)] }))).toEqual([]);
  });
  it("does not judge an answer it cannot read", () => {
    expect(specialistGaps({ narrative: "x", data: { metrics: [{ label: "bad" }] } })).toEqual([]);
  });
});

describe("reportGaps", () => {
  it("measures a report against its deliverable type", () => {
    const g = reportGaps("lead_gen_90", data() as never);
    expect(g).toEqual(["0 of 3 headline metrics", "0 of 2 charts", "0 of 3 roadmap items"]);
    expect(reportGaps("custom", data() as never)).toEqual([]);
  });
  it("a calendar deliverable wants calendar entries, not a roadmap", () => {
    expect(reportGaps("content_calendar", data() as never).join(" ")).toContain("calendar");
    expect(reportGaps("content_calendar", data() as never).join(" ")).not.toContain("roadmap");
  });
});

describe("fillFromSpecialists", () => {
  const specialists = [
    out({ metrics: [metric("Leads"), metric("CPL")], charts: [chart("Funnel")], roadmap: [item(1), item(2), item(3)], risks: ["Risk A"] }),
    out({ metrics: [metric("ROAS"), metric("Leads", 9)], charts: [chart("Budget"), chart("funnel")], risks: ["Risk A", "Risk B"] }),
  ];

  it("adds the specialists' figures, charts and roadmap when the consolidation left them out", () => {
    const r = fillFromSpecialists("lead_gen_90", out({ metrics: [metric("Own")] }), specialists);
    expect(r.data.metrics.map((m) => m.label)).toEqual(["Own", "Leads", "CPL", "ROAS"]);
    expect(r.data.charts.map((c) => c.title)).toEqual(["Funnel", "Budget"]);
    expect(r.data.roadmap).toHaveLength(3);
    expect(r.data.risks).toEqual(["Risk A", "Risk B"]);
  });

  it("never replaces what the consolidation wrote, and keeps a roadmap it already has", () => {
    const own = out({ charts: [chart("Mine")], roadmap: [item(1), item(2), item(3), item(4)] });
    const r = fillFromSpecialists("lead_gen_90", own, specialists);
    expect(r.data.charts[0].title).toBe("Mine");
    expect(r.data.roadmap).toHaveLength(4);
  });

  it("caps the headline figures and the charts", () => {
    const many = [out({ metrics: Array.from({ length: 10 }, (_, i) => metric(`m${i}`)), charts: Array.from({ length: 8 }, (_, i) => chart(`c${i}`)) })];
    const r = fillFromSpecialists("lead_gen_90", out({}), many);
    expect(r.data.metrics).toHaveLength(6);
    expect(r.data.charts).toHaveLength(4);
  });

  it("leaves a custom brief alone, and survives specialists it cannot read", () => {
    expect(fillFromSpecialists("custom", out({}), specialists).data.metrics).toEqual([]);
    const r = fillFromSpecialists("lead_gen_90", out({}), [{ data: { metrics: [{ bad: 1 }] } }, null, ...specialists]);
    expect(r.data.metrics.length).toBeGreaterThan(0);
  });

  it("a calendar deliverable gets its calendar from the specialists", () => {
    const r = fillFromSpecialists("content_calendar", out({}), [out({ calendar: Array.from({ length: 10 }, (_, i) => day(i + 1)) })]);
    expect(r.data.calendar).toHaveLength(10);
  });
});
