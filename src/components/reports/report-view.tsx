import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { RunDetail } from "@/lib/runs/queries";
import { parseReportData, splitMetrics } from "@/lib/reports/model";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { ChartCard } from "./chart-card";
import { EvidencePanel } from "./evidence-panel";
import { KpiTiles, MetricList } from "./kpi-tiles";
import { Narrative } from "./narrative";
import { CalendarView, Roadmap } from "./roadmap";

// The report page (spec 7.6): headline figures, charts and the roadmap first, then the narrative,
// the specialists' sections and the QA findings. Read-only; every reader who can see the run sees it.
export function ReportView({ run, agencyId }: { run: RunDetail; agencyId: string }) {
  const t = useTranslations("reports");
  const tq = useTranslations("runs.verdict");
  const ta = useTranslations("runs.agents");
  const tl = useTranslations("runs.languages");
  const format = useFormatter();
  const locale = useLocale();
  const data = parseReportData(run.result);
  const { tiles, rest } = splitMetrics(data?.metrics ?? []);
  const specialists = run.steps.filter((s) => s.stepKey.startsWith("spec:") && s.status === "completed" && s.narrative);
  const narrative = run.result?.narrative ?? "";

  return (
    <div className="flex flex-col gap-6 p-6" data-testid="report">
      <div className="flex flex-col gap-1">
        <Link href={`/app/${agencyId}/runs/${run.id}`} className="text-sm text-muted-foreground underline underline-offset-4">
          {t("backToRun")}
        </Link>
        <h1 className="text-2xl font-bold">
          <bdi>{run.clientName}</bdi> · {locale === "ar" ? run.typeName.ar : run.typeName.en}
        </h1>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <RunStatusBadge status={run.status} />
          {run.qaVerdict && (
            <span className="rounded-full border px-2 py-0.5 text-xs font-medium" data-testid="report-qa-verdict" data-verdict={run.qaVerdict}>
              {t("qa")}: {tq(run.qaVerdict)}
            </span>
          )}
          <span>{tl(run.language === "ar" ? "ar" : "en")}</span>
          <span>{format.dateTime(new Date(run.finishedAt ?? run.createdAt), { dateStyle: "medium" })}</span>
        </div>
        {run.qaVerdict && run.qaVerdict !== "pass" && (
          <p className="text-sm text-amber-700 dark:text-amber-300" data-testid="report-not-passed">
            {t("notPassed")}
          </p>
        )}
      </div>

      {data && <KpiTiles metrics={tiles} />}
      {data && data.charts.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2" data-testid="report-charts">
          {data.charts.map((c, i) => (
            <ChartCard key={i} chart={c} />
          ))}
        </div>
      )}
      {data && <Roadmap items={data.roadmap} />}
      {data && <CalendarView items={data.calendar} />}
      {data && <MetricList metrics={rest} />}
      {data && <EvidencePanel data={data} />}
      {!data && run.result?.data != null && (
        <p className="text-sm text-muted-foreground" data-testid="report-bad-spec">
          {t("badSpec")}
        </p>
      )}

      {narrative && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t("narrative")}</h2>
          <Narrative text={narrative} testId="report-narrative" />
        </section>
      )}

      {specialists.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="report-specialists">
          <h2 className="text-lg font-semibold">{t("specialists")}</h2>
          {specialists.map((s) => {
            const agent = s.stepKey.slice("spec:".length);
            return (
              <details key={s.id} className="rounded-lg border bg-card p-3" data-testid={`report-specialist-${agent}`}>
                <summary className="cursor-pointer text-sm font-medium">{ta.has(agent) ? ta(agent) : agent}</summary>
                <div className="mt-2">
                  <Narrative text={s.narrative ?? ""} />
                </div>
              </details>
            );
          })}
        </section>
      )}

      {run.qaIssues.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="report-qa-issues">
          <h2 className="text-lg font-semibold">{t("qaFindings")}</h2>
          <ul className="list-disc ps-5 text-sm text-muted-foreground">
            {run.qaIssues.map((i, n) => (
              <li key={n}>
                [{i.severity}] <bdi>{i.location}</bdi>: <bdi>{i.problem}</bdi>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
