import { describe, expect, it } from "vitest";
import { cannedOutput } from "@/lib/ai/schemas";
import { applyEdits, editsFromReport, type ReportEdits } from "@/lib/reports/edit";
import { parseReportData } from "@/lib/reports/model";

const base = () => parseReportData({ data: cannedOutput("consolidator") })!;
const same = (): ReportEdits => ({ narrative: "Text", ...editsFromReport(base()) });

describe("editsFromReport", () => {
  it("lists only the editable fields, in order", () => {
    const e = editsFromReport(base());
    expect(e.metrics[0]).toEqual({ label: "Monthly leads now", value: 140, unit: null });
    expect(e.charts[0].series[0].points[0]).toEqual({ label: "Visitors", value: 18000 });
    expect(e.roadmap[1]).toMatchObject({ workstream: "Paid", start_week: 3, end_week: 12 });
  });
});

describe("applyEdits", () => {
  it("keeps every origin when nothing changed", () => {
    const r = applyEdits(base(), same());
    expect(r.ok && r.data).toEqual(base());
  });

  it("marks a changed figure as edited and keeps its source and the rest", () => {
    const e = same();
    e.metrics[0].value = 200;
    const r = applyEdits(base(), e);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.metrics[0]).toMatchObject({ value: 200, origin: "edited", source: { kind: "profile", ref: "goals" } });
    expect(r.data.metrics[1].origin).toBe("target");
  });

  it("a changed label alone keeps the origin: only numbers change the tag", () => {
    const e = same();
    e.metrics[1].label = "Lead target";
    const r = applyEdits(base(), e);
    expect(r.ok && r.data.metrics[1]).toMatchObject({ label: "Lead target", origin: "target" });
  });

  it("fills in an unknown figure and tags it edited", () => {
    const e = same();
    e.metrics[3].value = 25;
    const r = applyEdits(base(), e);
    expect(r.ok && r.data.metrics[3]).toMatchObject({ value: 25, origin: "edited" });
  });

  it("edits an activity: a new cost or result is the agency's, the rest keeps its origin", () => {
    const e = same();
    e.activities[1] = { ...e.activities[1], activity: "Launch ads", end_week: 10, cost: 950 };
    e.activities[9].result = 12;
    e.activities[2].unit = "contacts";
    const r = applyEdits(base(), e);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.activities[1]).toMatchObject({ activity: "Launch ads", end_week: 10, cost: { value: 950, origin: "edited", note: "Fake estimate" }, result: { origin: "target" } });
    expect(r.data.activities[9].result).toMatchObject({ value: 12, origin: "edited" });
    expect(r.data.activities[2].result).toMatchObject({ unit: "contacts", origin: "target" });
    expect(applyEdits(base(), { ...e, activities: e.activities.slice(1) }).ok).toBe(false);
    expect(applyEdits(base(), { ...e, activities: e.activities.map((a) => ({ ...a, start_week: 9, end_week: 2 })) }).ok).toBe(false);
  });

  it("marks a chart series edited when one of its points changed", () => {
    const e = same();
    e.charts[1].series[0].points[0].value = 55;
    const r = applyEdits(base(), e);
    expect(r.ok && r.data.charts[1].series[0].origin).toBe("edited");
    expect(r.ok && r.data.charts[0].series[0].origin).toBe("target");
  });

  it("edits chart titles, labels and roadmap items", () => {
    const e = same();
    e.charts[0].title = "Funnel";
    e.charts[0].series[0].points[0].label = "Visits";
    e.roadmap[0] = { workstream: "Data", item: "Tracking", start_week: 2, end_week: 4, owner: "me" };
    const r = applyEdits(base(), e);
    expect(r.ok && r.data.charts[0].title).toBe("Funnel");
    expect(r.ok && r.data.charts[0].series[0].origin).toBe("target");
    expect(r.ok && r.data.roadmap[0]).toMatchObject({ workstream: "Data", start_week: 2, end_week: 4, depends_on: null });
  });

  it("keeps an earlier edit's tag when the value is untouched", () => {
    const first = applyEdits(base(), { ...same(), metrics: same().metrics.map((m, i) => (i === 0 ? { ...m, value: 1 } : m)) });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const again = applyEdits(first.data, { narrative: "x", ...editsFromReport(first.data) });
    expect(again.ok && again.data.metrics[0].origin).toBe("edited");
  });

  it("rejects added or removed items and impossible weeks", () => {
    const fewer = same();
    fewer.metrics.pop();
    expect(applyEdits(base(), fewer)).toEqual({ ok: false });
    const points = same();
    points.charts[0].series[0].points.pop();
    expect(applyEdits(base(), points)).toEqual({ ok: false });
    const weeks = same();
    weeks.roadmap[0].end_week = 0;
    expect(applyEdits(base(), weeks)).toEqual({ ok: false });
    const blank = same();
    blank.metrics[0].label = "  ";
    expect(applyEdits(base(), blank)).toEqual({ ok: false });
  });
});
