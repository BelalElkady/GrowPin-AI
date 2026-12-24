import { useFormatter, useTranslations } from "next-intl";
import { textDirection } from "@/lib/i18n/direction";
import type { ReportMetric } from "@/lib/reports/model";
import { Bidi, Figures } from "./bidi";
import { OriginTag, type Audience } from "./origin-tag";

export function MetricValue({ m }: { m: Pick<ReportMetric, "value" | "unit"> }) {
  const format = useFormatter();
  if (m.value == null) return <span>—</span>;
  const value = format.number(m.value, { maximumFractionDigits: 2 });
  // An Arabic unit ("عميل") follows the page's direction; the figure itself always reads LTR.
  // A symbol or currency code stays beside its figure.
  if (m.unit && textDirection(m.unit) === "rtl")
    return (
      <span className="tabular-nums">
        <bdi dir="ltr">{value}</bdi> <bdi dir="rtl">{m.unit}</bdi>
      </span>
    );
  return (
    <span dir="ltr" className="tabular-nums">
      {value}
      {m.unit ? ` ${m.unit}` : ""}
    </span>
  );
}

function Why({ m }: { m: ReportMetric }) {
  const t = useTranslations("reports");
  if (m.origin === "unknown" && m.needs)
    return (
      <p className="text-xs text-muted-foreground align-page" dir={textDirection(m.needs)}>
        <Figures text={t("needs", { what: m.needs })} />
      </p>
    );
  if (m.rationale)
    return (
      <p className="text-xs text-muted-foreground align-page" dir={textDirection(m.rationale)}>
        <Figures text={m.rationale} />
      </p>
    );
  return null;
}

export function KpiTiles({ metrics, audience = "agency", scope = "report" }: { metrics: ReportMetric[]; audience?: Audience; scope?: string }) {
  if (!metrics.length) return null;
  return (
    <div
      className={`grid gap-3 sm:grid-cols-2 ${metrics.length > 4 ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}
      data-testid={`${scope}-tiles`}
    >
      {metrics.map((m, i) => (
        <div
          key={i}
          className="flex flex-col gap-1 rounded-lg border bg-card p-3"
          data-testid={`${scope}-tile`}
        >
          <span className="text-xs uppercase text-muted-foreground ltr:tracking-wide">
            <Bidi text={m.label} />
            {m.period && (
              <>
                {" · "}
                <Bidi text={m.period} />
              </>
            )}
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
            <Bidi className="font-medium" text={m.label} />
            <MetricValue m={m} />
            <OriginTag origin={m.origin} audience={audience} />
          </li>
        ))}
      </ul>
    </div>
  );
}
