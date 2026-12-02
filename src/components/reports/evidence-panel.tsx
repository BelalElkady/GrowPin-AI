import { useTranslations } from "next-intl";
import { Bidi } from "./bidi";
import {
  originCounts,
  sourcesUsed,
  type Origin,
  type ReportData,
} from "@/lib/reports/model";
import { OriginTag } from "./origin-tag";

const ORIGINS: Origin[] = [
  "client_data",
  "target",
  "assumption",
  "benchmark",
  "unknown",
  "edited",
];

function List({
  title,
  items,
  testId,
}: {
  title: string;
  items: string[];
  testId: string;
}) {
  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-1" data-testid={testId}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="list-disc ps-5 text-sm text-muted-foreground">
        {items.map((s, i) => (
          <li key={i}>
            <Bidi text={s} />
          </li>
        ))}
      </ul>
    </div>
  );
}

// "Evidence & limitations": what the figures rest on, and what is missing.
export function EvidencePanel({ data }: { data: ReportData }) {
  const t = useTranslations("reports.evidence");
  const ts = useTranslations("reports.sourceKinds");
  const counts = originCounts(data);
  const sources = sourcesUsed(data);
  return (
    <details
      className="rounded-lg border bg-card p-4"
      data-testid="report-evidence"
      open
    >
      <summary className="cursor-pointer text-sm font-semibold">
        {t("title")}
      </summary>
      <div className="mt-3 flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">{t("figures")}</h3>
          <ul className="flex flex-wrap gap-3 text-sm">
            {ORIGINS.filter((o) => counts[o] > 0).map((o) => (
              <li key={o} className="flex items-center gap-1.5">
                <OriginTag origin={o} />
                <span className="tabular-nums">{counts[o]}</span>
              </li>
            ))}
            {data.metrics.length === 0 && (
              <li className="text-muted-foreground">{t("noFigures")}</li>
            )}
          </ul>
        </div>
        <div className="flex flex-col gap-1" data-testid="report-sources">
          <h3 className="text-sm font-semibold">{t("sources")}</h3>
          {sources.length ? (
            <ul className="list-disc ps-5 text-sm text-muted-foreground">
              {sources.map((s, i) => (
                <li key={i}>
                  {ts.has(s.kind) ? ts(s.kind) : s.kind}
                  {s.ref ? ": " : ""}
                  {s.ref && <bdi>{s.ref}</bdi>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("noSources")}</p>
          )}
        </div>
        <List title={t("gaps")} items={data.data_gaps} testId="report-gaps" />
        <List
          title={t("assumptions")}
          items={data.assumptions}
          testId="report-assumptions"
        />
        <List title={t("risks")} items={data.risks} testId="report-risks" />
      </div>
    </details>
  );
}
