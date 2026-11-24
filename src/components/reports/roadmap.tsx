import { useLocale, useTranslations } from "next-intl";
import {
  ganttBar,
  weekCount,
  monthGrid,
  calendarMonths,
} from "@/lib/reports/geometry";
import type { ReportData } from "@/lib/reports/model";

// Workstreams as rows and weeks as columns. The grid follows the page direction, so the
// timeline mirrors in Arabic.
export function Roadmap({ items }: { items: ReportData["roadmap"] }) {
  const t = useTranslations("reports");
  if (!items.length) return null;
  const weeks = weekCount(items);
  return (
    <section
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
      data-testid="report-roadmap"
    >
      <h2 className="text-sm font-semibold">{t("roadmap")}</h2>
      <div className="overflow-x-auto">
        <div
          className="grid min-w-[36rem] gap-y-1.5 text-xs"
          style={{
            gridTemplateColumns: `9rem repeat(${weeks}, minmax(0, 1fr))`,
          }}
        >
          <span />
          {Array.from({ length: weeks }, (_, i) => (
            <span
              key={i}
              className="text-center text-[10px] text-muted-foreground"
              dir="ltr"
            >
              {i + 1}
            </span>
          ))}
          {items.map((it, i) => {
            const bar = ganttBar(it.start_week, it.end_week, weeks);
            return (
              <div
                key={i}
                className="contents"
                data-testid="report-roadmap-item"
              >
                <span className="truncate pe-2" style={{ gridColumn: 1, gridRow: i + 2 }}>
                  <bdi className="font-medium">{it.workstream}</bdi>
                </span>
                <div
                  className="truncate rounded bg-primary/80 px-2 py-0.5 text-primary-foreground"
                  style={{ gridColumn: `${bar.start + 1} / span ${bar.span}`, gridRow: i + 2 }}
                  title={t("roadmapWeeks", {
                    start: it.start_week,
                    end: it.end_week,
                    owner: it.owner,
                  })}
                >
                  <bdi>{it.item}</bdi>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-[10px] text-muted-foreground">{t("weeksNote")}</p>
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
          <div key={ym} className="flex flex-col gap-1 overflow-x-auto">
            <h3 className="text-xs font-medium">{monthName(ym)}</h3>
            <table className="w-full min-w-[32rem] table-fixed border-collapse text-[10px]">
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
                              className="mt-0.5 block truncate rounded bg-primary/80 px-1 text-primary-foreground"
                              title={`${it.channel} · ${it.format}`}
                              data-testid="report-calendar-item"
                            >
                              <bdi>{it.topic}</bdi>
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
