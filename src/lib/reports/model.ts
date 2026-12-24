import type { z } from "zod";
import { editableReportData } from "@/lib/ai/schemas";

export type ReportData = z.infer<typeof editableReportData>;
export type ReportMetric = ReportData["metrics"][number];
export type ReportChart = ReportData["charts"][number];
export type Origin = ReportMetric["origin"];

export const MAX_TILES = 6;

// The merged report spec saved on a finished run. A spec that does not match the schema is not
// drawn at all, so a malformed chart can never show an invented number as a fact.
export function parseReportData(
  result: { data?: unknown } | null | undefined,
): ReportData | null {
  if (!result || result.data == null) return null;
  // The worker saves the consolidator's whole answer ({ narrative, data }) as the result's data.
  const raw = result.data as { narrative?: unknown; data?: unknown };
  const inner =
    typeof raw === "object" &&
    raw !== null &&
    "narrative" in raw &&
    "data" in raw
      ? raw.data
      : raw;
  const parsed = editableReportData.safeParse(inner);
  return parsed.success ? parsed.data : null;
}

export function hasVisuals(d: ReportData): boolean {
  return (
    d.metrics.length + d.charts.length + d.roadmap.length + d.activities.length + d.calendar.length >
    0
  );
}

// Tiles show the first figures; the rest go to the full list below them.
export function splitMetrics(metrics: ReportMetric[]): {
  tiles: ReportMetric[];
  rest: ReportMetric[];
} {
  return { tiles: metrics.slice(0, MAX_TILES), rest: metrics.slice(MAX_TILES) };
}

export type SourceUsed = { kind: string; ref: string | null };

// The distinct profile fields, documents, files and pages the report's figures lean on.
export function sourcesUsed(d: ReportData): SourceUsed[] {
  const seen = new Set<string>();
  const out: SourceUsed[] = [];
  for (const m of d.metrics) {
    if (m.source.kind === "none") continue;
    const key = `${m.source.kind}:${m.source.ref ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: m.source.kind, ref: m.source.ref });
  }
  return out;
}

export function originCounts(d: ReportData): Record<Origin, number> {
  const c: Record<Origin, number> = {
    client_data: 0,
    target: 0,
    assumption: 0,
    benchmark: 0,
    unknown: 0,
    edited: 0,
  };
  for (const m of d.metrics) c[m.origin] += 1;
  return c;
}

// A report with nothing in it; the base for editing a report whose figures could not be read.
export const emptyReport = (): ReportData => ({
  metrics: [],
  charts: [],
  roadmap: [],
  activities: [],
  calendar: [],
  risks: [],
  assumptions: [],
  data_gaps: [],
  budget: null,
});

export type ClientOrigin = "client_data" | "target" | "estimate" | "unknown";

// What an agency's client reads (spec 7.7): assumptions, benchmarks and figures the agency
// changed all read as "Estimate"; "edited by agency" is never shown to the client.
export function clientOrigin(o: Origin): ClientOrigin {
  if (o === "client_data" || o === "target" || o === "unknown") return o;
  return "estimate";
}
