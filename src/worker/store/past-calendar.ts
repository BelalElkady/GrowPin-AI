import { parseReportData } from "@/lib/reports/model";

export const PAST_CALENDAR_MAX = 60;

// The dated entries of a saved report (a run's result data, or the data of a later version of it), as the
// account check's get_past_calendar tool shows them. Empty for a report that does not parse.
export function pastEntries(reportData: unknown): { date: string; format: string; topic: string }[] {
  const calendar = parseReportData({ data: reportData })?.calendar ?? [];
  return calendar.slice(0, PAST_CALENDAR_MAX).map((e) => ({ date: e.date, format: e.format, topic: e.topic }));
}
