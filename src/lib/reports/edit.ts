import { z } from "zod";
import { editableReportData } from "@/lib/ai/schemas";
import type { ReportData } from "./model";

// What an agency may change on a finished report (spec 7.6): the narrative, figure and chart
// values and labels, roadmap items and activities. Everything else (sources, rationales, the origin of
// untouched figures) is taken from the version being edited, never from the browser.

const text = z.string().trim().min(1).max(500);
const value = z.number().finite().nullable();
const week = z.number().int().min(1).max(52);

export const reportEditsSchema = z.object({
  narrative: z.string().trim().min(1).max(100_000),
  metrics: z
    .array(
      z.object({
        label: text,
        value,
        unit: z.string().trim().max(40).nullable(),
      }),
    )
    .max(200),
  charts: z
    .array(
      z.object({
        title: text,
        series: z.array(
          z.object({
            name: z.string().trim().max(500),
            points: z.array(
              z.object({ label: z.string().trim().max(500), value }),
            ),
          }),
        ),
      }),
    )
    .max(50),
  roadmap: z
    .array(
      z.object({
        workstream: z.string().trim().max(500),
        item: text,
        start_week: week,
        end_week: week,
        owner: z.string().trim().max(500),
      }),
    )
    .max(300),
  activities: z
    .array(
      z.object({
        activity: text,
        owner: z.string().trim().max(500),
        start_week: week,
        end_week: week,
        cost: value,
        kpi: z.string().trim().max(500),
        result: value,
        unit: z.string().trim().max(40).nullable(),
      }),
    )
    .max(300)
    .default([]),
});

export type ReportEdits = z.infer<typeof reportEditsSchema>;

export function editsFromReport(d: ReportData): Omit<ReportEdits, "narrative"> {
  return {
    metrics: d.metrics.map((m) => ({
      label: m.label,
      value: m.value,
      unit: m.unit,
    })),
    charts: d.charts.map((c) => ({
      title: c.title,
      series: c.series.map((s) => ({
        name: s.name,
        points: s.points.map((p) => ({ label: p.label, value: p.value })),
      })),
    })),
    roadmap: d.roadmap.map((r) => ({
      workstream: r.workstream,
      item: r.item,
      start_week: r.start_week,
      end_week: r.end_week,
      owner: r.owner,
    })),
    activities: d.activities.map((a) => ({
      activity: a.activity,
      owner: a.owner,
      start_week: a.start_week,
      end_week: a.end_week,
      cost: a.cost.value,
      kpi: a.kpi,
      result: a.result.value,
      unit: a.result.unit,
    })),
  };
}

// A figure keeps its origin until its number changes.
const changed = <F extends { value: number | null; origin: string }>(f: F, value: number | null) =>
  value === f.value ? f : { ...f, value, origin: "edited" as const };

export type ApplyResult = { ok: true; data: ReportData } | { ok: false };

// Applies the edits to `base`. The shape cannot change (no items added or removed). A figure whose
// number changed, and a chart series with a changed point, become "edited by agency".
export function applyEdits(
  base: ReportData,
  edits: Omit<ReportEdits, "narrative"> & { narrative?: string },
): ApplyResult {
  const parsed = reportEditsSchema.omit({ narrative: true }).safeParse(edits);
  if (!parsed.success) return { ok: false };
  const e = parsed.data;
  if (
    e.metrics.length !== base.metrics.length ||
    e.charts.length !== base.charts.length ||
    e.roadmap.length !== base.roadmap.length ||
    e.activities.length !== base.activities.length ||
    e.charts.some(
      (c, i) =>
        c.series.length !== base.charts[i].series.length ||
        c.series.some(
          (s, si) =>
            s.points.length !== base.charts[i].series[si].points.length,
        ),
    )
  )
    return { ok: false };

  const next: ReportData = {
    ...base,
    metrics: base.metrics.map((m, i) => ({
      ...m,
      label: e.metrics[i].label,
      value: e.metrics[i].value,
      unit: e.metrics[i].unit,
      origin: e.metrics[i].value !== m.value ? "edited" : m.origin,
    })),
    charts: base.charts.map((c, i) => ({
      ...c,
      title: e.charts[i].title,
      series: c.series.map((s, si) => {
        const ed = e.charts[i].series[si];
        const moved = ed.points.some(
          (p, pi) => p.value !== s.points[pi].value,
        );
        return {
          ...s,
          name: ed.name,
          origin: moved ? "edited" : s.origin,
          points: ed.points,
        };
      }),
    })),
    roadmap: base.roadmap.map((r, i) => ({ ...r, ...e.roadmap[i] })),
    activities: base.activities.map((a, i) => {
      const { cost, result, unit, ...words } = e.activities[i];
      return { ...a, ...words, cost: changed(a.cost, cost), result: { ...changed(a.result, result), unit } };
    }),
  };
  const checked = editableReportData.safeParse(next);
  return checked.success ? { ok: true, data: checked.data } : { ok: false };
}
