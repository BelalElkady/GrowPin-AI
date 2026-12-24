import { useFormatter, useTranslations } from "next-intl";
import { textDirection } from "@/lib/i18n/direction";
import { activityCosts, knownValue, type ActivityFigure } from "@/lib/reports/budget";
import { sortActivities } from "@/lib/reports/chart-shape";
import type { ReportData } from "@/lib/reports/model";
import { Bidi, Figures } from "./bidi";
import { MetricValue } from "./kpi-tiles";
import { OriginTag, type Audience } from "./origin-tag";

function Figure({ figure, unit, audience }: { figure: ActivityFigure; unit: string | null; audience: Audience }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="font-semibold">
        <MetricValue m={{ value: knownValue(figure), unit }} />
      </span>
      <OriginTag origin={figure.origin} audience={audience} />
      {figure.note && (
        <span className="text-[11px] leading-snug text-muted-foreground align-page" dir={textDirection(figure.note)}>
          <Figures text={figure.note} />
        </span>
      )}
    </div>
  );
}

// Who does what, when, for how much and to what end. A table on paper and on wide screens; on a phone
// every activity is a card, each value under its own heading.
export function Activities({ data, audience = "agency" }: { data: ReportData; audience?: Audience }) {
  const t = useTranslations("reports");
  const ta = useTranslations("reports.activities");
  const format = useFormatter();
  if (!data.activities.length) return null;
  const { budget } = data;
  const costs = activityCosts(data.activities, budget?.currency ?? null);
  const money = (value: number, currency: string | null) => (
    <span dir="ltr" className="font-semibold tabular-nums text-foreground">
      {format.number(value, { maximumFractionDigits: 2 })}
      {currency ? ` ${currency}` : ""}
    </span>
  );
  const heads = ["activity", "owner", "weeks", "cost", "kpi", "result"] as const;
  const cell = "p-2 align-top max-sm:flex max-sm:flex-col max-sm:items-start max-sm:gap-0.5 max-sm:p-0";
  const Label = ({ of }: { of: (typeof heads)[number] }) => (
    <span className="text-[11px] text-muted-foreground sm:hidden">{ta(of)}</span>
  );
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" data-testid="report-activities">
      <h2 className="text-sm font-semibold">{ta("title")}</h2>
      <table className="w-full border-collapse text-xs max-sm:block">
        <thead className="max-sm:hidden">
          <tr className="border-b">
            {heads.map((h) => (
              <th key={h} scope="col" className="p-2 text-start font-medium text-muted-foreground">
                {ta(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="max-sm:flex max-sm:flex-col max-sm:gap-3">
          {sortActivities(data.activities).map((a, i) => (
            <tr
              key={i}
              className="break-inside-avoid border-b last:border-b-0 max-sm:grid max-sm:grid-cols-2 max-sm:gap-3 max-sm:rounded-lg max-sm:border max-sm:p-3 max-sm:last:border-b"
              data-testid="report-activity"
            >
              <td className={`${cell} font-semibold max-sm:col-span-2 max-sm:text-sm sm:w-[24%]`}>
                <Bidi text={a.activity} />
              </td>
              <td className={cell}>
                <Label of="owner" />
                <Bidi text={a.owner} />
              </td>
              <td className={cell}>
                <Label of="weeks" />
                {a.start_week === a.end_week ? t("weekOne", { n: a.start_week }) : t("weekRange", { start: a.start_week, end: a.end_week })}
              </td>
              <td className={`${cell} sm:w-[20%]`}>
                <Label of="cost" />
                {/* A cost that names no currency is in the plan's. */}
                <Figure figure={a.cost} unit={a.cost.unit ?? costs.currency} audience={audience} />
              </td>
              <td className={cell}>
                <Label of="kpi" />
                <Bidi text={a.kpi} />
              </td>
              <td className={`${cell} max-sm:col-span-2 sm:w-[20%]`}>
                <Label of="result" />
                <Figure figure={a.result} unit={a.result.unit} audience={audience} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap gap-x-6 gap-y-1 border-t pt-3 text-xs text-muted-foreground" data-testid="report-activities-total">
        <span>
          {ta("total")}: {money(costs.total, costs.currency)}
        </span>
        {budget && (
          <span>
            {ta("budget")}: {money(budget.value, budget.currency)}
          </span>
        )}
        {costs.unknown > 0 && <span>{ta("unknown", { count: costs.unknown })}</span>}
        {costs.foreign > 0 && <span>{ta("foreign", { count: costs.foreign })}</span>}
      </div>
    </section>
  );
}
