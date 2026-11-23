// Pure layout maths for the report charts, so it can be tested without a browser.

const num = (v: number | null): number =>
  v == null || !Number.isFinite(v) || v < 0 ? 0 : v;

// Width of each bar as a percentage of the largest value (0 for a missing value).
export function barPercents(values: (number | null)[]): number[] {
  const max = Math.max(0, ...values.map(num));
  return values.map((v) =>
    max === 0 ? 0 : Math.round((num(v) / max) * 1000) / 10,
  );
}

// Share of the total for each value, in percent (0 when everything is empty).
export function sharePercents(values: (number | null)[]): number[] {
  const total = values.reduce<number>((s, v) => s + num(v), 0);
  return values.map((v) =>
    total === 0 ? 0 : Math.round((num(v) / total) * 1000) / 10,
  );
}

export type DonutArc = { dash: number; gap: number; offset: number };

// Stroke dash settings for a donut of circumference `c`; each arc starts where the last ended.
export function donutArcs(values: (number | null)[], c: number): DonutArc[] {
  const total = values.reduce<number>((s, v) => s + num(v), 0);
  let used = 0;
  return values.map((v) => {
    const len = total === 0 ? 0 : (num(v) / total) * c;
    const arc = { dash: len, gap: c - len, offset: -used };
    used += len;
    return arc;
  });
}

// Points of a line for a chart `w` by `h`. Missing values break the line (null y). In a
// right-to-left page the first point sits on the right.
export function linePoints(
  values: (number | null)[],
  w: number,
  h: number,
  max: number,
  rtl: boolean,
): { x: number; y: number | null }[] {
  const n = values.length;
  return values.map((v, i) => {
    const frac = n <= 1 ? 0.5 : i / (n - 1);
    const x = (rtl ? 1 - frac : frac) * w;
    const y =
      v == null || !Number.isFinite(v)
        ? null
        : max <= 0
          ? h
          : h - (Math.max(0, v) / max) * h;
    return {
      x: Math.round(x * 10) / 10,
      y: y == null ? null : Math.round(y * 10) / 10,
    };
  });
}

// Runs of consecutive present points, as SVG point lists (a missing value ends a run).
export function lineRuns(pts: { x: number; y: number | null }[]): string[] {
  const runs: string[] = [];
  let cur: string[] = [];
  for (const p of pts) {
    if (p.y == null) {
      if (cur.length) runs.push(cur.join(" "));
      cur = [];
    } else cur.push(`${p.x},${p.y}`);
  }
  if (cur.length) runs.push(cur.join(" "));
  return runs;
}

export type GanttBar = { start: number; span: number };

// Grid column (1-based) and span for a roadmap bar over `weeks` columns.
export function ganttBar(
  startWeek: number,
  endWeek: number,
  weeks: number,
): GanttBar {
  const start = Math.min(Math.max(1, startWeek), weeks);
  const end = Math.min(Math.max(start, endWeek), weeks);
  return { start, span: end - start + 1 };
}

export function weekCount(items: { end_week: number }[]): number {
  return Math.max(4, ...items.map((i) => i.end_week));
}

// Month grid for a calendar: weeks start on Sunday; days outside the month are null.
export function monthGrid(year: number, month: number): (number | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells: (number | null)[] = [
    ...Array<null>(first).fill(null),
    ...Array.from({ length: days }, (_, i) => i + 1),
  ];
  while (cells.length % 7) cells.push(null);
  const rows: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

// The distinct year-months (YYYY-MM) that have items, in order.
export function calendarMonths(dates: string[]): string[] {
  return [
    ...new Set(
      dates
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .map((d) => d.slice(0, 7)),
    ),
  ].sort();
}
