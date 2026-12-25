import { useLocale, useTranslations } from "next-intl";
import { sortRoadmap } from "@/lib/reports/chart-shape";
import {
  ganttBar,
  weekCount,
  monthGrid,
  calendarMonths,
} from "@/lib/reports/geometry";
import type { ReportData } from "@/lib/reports/model";
import { Bidi } from "./bidi";

type Item = ReportData["roadmap"][number];

const color = (i: number) => `var(--chart-${(i % 6) + 1})`;

// Where the road bends for step i: the start half, then the end half, and so on.
const roadX = (i: number) => (i % 2 === 0 ? 25 : 75);

// One stretch of road. Every stretch meets the next at the middle of the row, upright, so the
// pieces join into one winding road.
function roadPath(i: number, count: number): string {
  const x = roadX(i);
  if (count === 1) return `M${x},34 L${x},66`;
  if (i === 0) return `M${x},50 C${x},78 50,72 50,100`;
  if (i === count - 1) return `M50,0 C50,28 ${x},22 ${x},50`;
  return `M50,0 C50,28 ${x},22 ${x},50 C${x},78 50,72 50,100`;
}

function weeksLabel(t: ReturnType<typeof useTranslations>, it: Item) {
  return it.start_week === it.end_week
    ? t("weekOne", { n: it.start_week })
    : t("weekRange", { start: it.start_week, end: it.end_week });
}

// The plan as a winding road: numbered stops in the order the work happens, each with its full text.
function Journey({ items, rtl }: { items: Item[]; rtl: boolean }) {
  const t = useTranslations("reports");
  return (
    <ol className="flex flex-col" data-testid="roadmap-journey">
      {items.map((it, i) => (
        <li
          key={i}
          className="relative flex min-h-36 break-inside-avoid items-center py-3"
          data-testid="report-roadmap-item"
        >
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className={`absolute inset-0 hidden size-full sm:block ${rtl ? "-scale-x-100" : ""}`}
            aria-hidden="true"
          >
            <path
              d={roadPath(i, items.length)}
              fill="none"
              stroke="var(--input)"
              strokeWidth="26"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={roadPath(i, items.length)}
              fill="none"
              stroke="var(--primary)"
              strokeWidth="2"
              strokeDasharray="7 8"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <div className="absolute inset-y-0 start-[1.1rem] w-1 rounded bg-input sm:hidden" aria-hidden="true" />
          <span
            className={`absolute top-1/2 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground shadow ring-4 ring-card max-sm:[inset-inline-start:0] sm:[inset-inline-start:var(--x)] ${rtl ? "sm:translate-x-1/2" : "sm:-translate-x-1/2"}`}
            style={{ "--x": `${roadX(i)}%` } as React.CSSProperties}
          >
            <span dir="ltr">{i + 1}</span>
          </span>
          <div
            className={`relative z-10 flex w-full flex-col gap-1.5 rounded-lg border bg-background p-4 max-sm:ms-14 max-sm:w-auto max-sm:flex-1 sm:w-[46%] ${i % 2 === 0 ? "sm:ms-auto" : "sm:me-auto"}`}
          >
            <span className="w-fit rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
              {weeksLabel(t, it)}
            </span>
            <h3 className="text-sm font-semibold">
              <Bidi text={it.workstream} />
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              <Bidi text={it.item} />
            </p>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground">
              <span>
                {t("ownerLabel")}: <Bidi className="font-medium text-foreground" text={it.owner} />
              </span>
              {it.depends_on && (
                <span>
                  {t("afterLabel")}: <Bidi className="font-medium text-foreground" text={it.depends_on} />
                </span>
              )}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

// The same plan against a week scale. The text sits beside each bar in full; the bar says when.
function Timeline({ items }: { items: Item[] }) {
  const t = useTranslations("reports");
  const weeks = weekCount(items);
  const streams = [...new Set(items.map((i) => i.workstream))];
  return (
    <div className="flex flex-col gap-2" data-testid="roadmap-timeline">
      <h3 className="text-xs font-semibold text-muted-foreground">{t("timeline")}</h3>
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={t("timeline")}>
        <div
          className="grid min-w-[40rem] items-center gap-y-2 text-xs"
          style={{ gridTemplateColumns: `minmax(11rem, 15rem) repeat(${weeks}, minmax(1.5rem, 1fr))` }}
        >
          <span />
          {Array.from({ length: weeks }, (_, i) => (
            <span key={i} className="border-s text-center text-[11px] text-muted-foreground" dir="ltr">
              {i + 1}
            </span>
          ))}
          {items.map((it, i) => {
            const bar = ganttBar(it.start_week, it.end_week, weeks);
            return (
              <div key={i} className="contents" data-testid="report-roadmap-row">
                <div className="pe-3 leading-tight" style={{ gridColumn: 1, gridRow: i + 2 }}>
                  <Bidi className="block font-semibold" text={it.workstream} />
                  <Bidi className="block text-[11px] text-muted-foreground" text={it.item} />
                </div>
                <div
                  className="flex h-6 items-center justify-center rounded-md px-1.5 text-[11px] font-semibold text-black"
                  style={{
                    gridColumn: `${bar.start + 1} / span ${bar.span}`,
                    gridRow: i + 2,
                    background: color(streams.indexOf(it.workstream)),
                  }}
                  title={t("roadmapWeeks", { start: it.start_week, end: it.end_week, owner: it.owner })}
                >
                  <span dir="ltr">
                    {it.start_week === it.end_week ? `W${it.start_week}` : `W${it.start_week}–${it.end_week}`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">{t("weeksNote")}</p>
    </div>
  );
}

export function Roadmap({ items }: { items: ReportData["roadmap"] }) {
  const t = useTranslations("reports");
  const rtl = useLocale() === "ar";
  if (!items.length) return null;
  const sorted = sortRoadmap(items);
  return (
    <section
      className="flex flex-col gap-5 rounded-lg border bg-card p-4"
      data-testid="report-roadmap"
    >
      <h2 className="text-sm font-semibold">{t("roadmap")}</h2>
      <Journey items={sorted} rtl={rtl} />
      <Timeline items={sorted} />
    </section>
  );
}

// A read-only month grid for the content type.
export function CalendarView({ items }: { items: ReportData["calendar"] }) {
  const t = useTranslations("reports");
  const locale = useLocale();
  if (!items.length) return null;
  const months = calendarMonths(items.map((i) => i.date));
  const monthName = (ym: string) =>
    new Intl.DateTimeFormat(locale, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${ym}-01T00:00:00Z`));
  const weekday = (i: number) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "short",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2026, 0, 4 + i)));
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      data-testid="report-calendar"
    >
      <h2 className="text-sm font-semibold">{t("calendar")}</h2>
      {months.map((ym) => {
        const [y, m] = ym.split("-").map(Number);
        const inMonth = items.filter((i) => i.date.startsWith(ym));
        return (
          <div key={ym} className="flex flex-col gap-1 overflow-x-auto" tabIndex={0} role="group" aria-label={monthName(ym)}>
            <h3 className="text-xs font-medium">{monthName(ym)}</h3>
            <table className="w-full min-w-[32rem] table-fixed border-collapse text-[11px]">
              <thead>
                <tr>
                  {Array.from({ length: 7 }, (_, i) => (
                    <th
                      key={i}
                      className="p-1 text-start font-medium text-muted-foreground"
                    >
                      {weekday(i)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {monthGrid(y, m).map((row, ri) => (
                  <tr key={ri}>
                    {row.map((day, ci) => {
                      const here =
                        day == null
                          ? []
                          : inMonth.filter(
                              (i) => Number(i.date.slice(8, 10)) === day,
                            );
                      return (
                        <td key={ci} className="h-14 border align-top p-1">
                          {day != null && (
                            <span className="text-muted-foreground">{day}</span>
                          )}
                          {here.map((it, k) => (
                            <span
                              key={k}
                              className="mt-0.5 block rounded bg-primary/80 px-1 leading-tight text-primary-foreground"
                              title={`${it.channel} · ${it.format} · ${it.topic}`}
                              data-testid="report-calendar-item"
                            >
                              <Bidi text={it.pillar ?? it.topic} />
                            </span>
                          ))}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </section>
  );
}
