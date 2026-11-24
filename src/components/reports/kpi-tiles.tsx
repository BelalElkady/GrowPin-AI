import { useFormatter, useTranslations } from "next-intl";
import type { ReportMetric } from "@/lib/reports/model";
import { OriginTag, type Audience } from "./origin-tag";

export function MetricValue({ m }: { m: ReportMetric }) {
  const format = useFormatter();
  if (m.value == null) return <span>—</span>;
  return (
    <span dir="ltr" className="tabular-nums">
      {format.number(m.value, { maximumFractionDigits: 2 })}
      {m.unit ? ` ${m.unit}` : ""}
    </span>
  );
}

function Why({ m }: { m: ReportMetric }) {
  const t = useTranslations("reports");
  if (m.origin === "unknown" && m.needs)
    return (
      <p className="text-xs text-muted-foreground">
        {t("needs", { what: m.needs })}
      </p>
    );
  if (m.rationale)
    return <p className="text-xs text-muted-foreground">{m.rationale}</p>;
  return null;
}

export function KpiTiles({ metrics, audience = "agency", scope = "report" }: { metrics: ReportMetric[]; audience?: Audience; scope?: string }) {
  if (!metrics.length) return null;
  return (
    <div
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      data-testid={`${scope}-tiles`}
    >
      {metrics.map((m, i) => (
        <div
          key={i}
          className="flex flex-col gap-1 rounded-lg border bg-card p-3"
          data-testid={`${scope}-tile`}
        >
          <span className="text-xs uppercase tracking-wide text-muted-foreground">
            <bdi>{m.label}</bdi>
            {m.period ? ` · ${m.period}` : ""}
          </span>
          <span className="text-2xl font-bold">
            <MetricValue m={m} />
          </span>
          <div>
            <OriginTag origin={m.origin} audience={audience} />
          </div>
          <Why m={m} />
        </div>
      ))}
    </div>
  );
}

// Figures beyond the tiles, as a plain list.
export function MetricList({ metrics, audience = "agency" }: { metrics: ReportMetric[]; audience?: Audience }) {
  const t = useTranslations("reports");
  if (!metrics.length) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="report-metric-list">
      <h3 className="text-sm font-semibold">{t("moreFigures")}</h3>
      <ul className="flex flex-col gap-1 text-sm">
        {metrics.map((m, i) => (
          <li key={i} className="flex flex-wrap items-center gap-2">
            <bdi className="font-medium">{m.label}</bdi>
            <MetricValue m={m} />
            <OriginTag origin={m.origin} audience={audience} />
          </li>
        ))}
      </ul>
    </div>
  );
}
