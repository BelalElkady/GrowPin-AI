import { useFormatter, useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/app-shell/page-header";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { RunDetail } from "@/lib/runs/queries";
import { parseReportData, splitMetrics } from "@/lib/reports/model";
import type { ReportVersion } from "@/lib/reports/queries";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { ChartCard } from "./chart-card";
import { EvidencePanel } from "./evidence-panel";
import { KpiTiles, MetricList } from "./kpi-tiles";
import { Narrative } from "./narrative";
import { CalendarView, Roadmap } from "./roadmap";

// The figures and charts a specialist produced, shown inside its own section.
function SpecialistVisuals({ data }: { data: unknown }) {
  const d = parseReportData({ data });
  if (!d || (d.metrics.length === 0 && d.charts.length === 0)) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="specialist-visuals">
      <KpiTiles metrics={d.metrics.slice(0, 4)} scope="specialist" />
      {d.charts.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {d.charts.map((c, i) => (
            <ChartCard key={i} chart={c} scope="specialist" />
          ))}
        </div>
      )}
    </div>
  );
}

// The report page (spec 7.6): headline figures, charts and the roadmap first, then the narrative,
// the specialists' sections and the QA findings. Read-only; every reader who can see the run sees it.
export function ReportView({
  run,
  agencyId,
  version,
  versions,
  canEdit,
}: {
  run: RunDetail;
  agencyId: string;
  version: ReportVersion;
  versions: ReportVersion[];
  canEdit: boolean;
}) {
  const t = useTranslations("reports");
  const tq = useTranslations("runs.verdict");
  const ta = useTranslations("runs.agents");
  const tl = useTranslations("runs.languages");
  const format = useFormatter();
  const locale = useLocale();
  const data = parseReportData({ data: version.data });
  const { tiles, rest } = splitMetrics(data?.metrics ?? []);
  const specialists = run.steps.filter(
    (s) =>
      s.stepKey.startsWith("spec:") && s.status === "completed" && s.narrative,
  );
  const narrative = version.narrative;
  const latest = versions[versions.length - 1].version;
  const base = `/app/${agencyId}/runs/${run.id}/report`;

  return (
    <div className="flex flex-col gap-6 px-6 py-8" data-testid="report">
      <div className="flex flex-col gap-3">
        <Link
          href={`/app/${agencyId}/runs/${run.id}`}
          className="text-sm text-muted-foreground underline underline-offset-4"
        >
          {t("backToRun")}
        </Link>
        <PageHeader
          title={
            <>
              <bdi>{run.clientName}</bdi> ·{" "}
              {locale === "ar" ? run.typeName.ar : run.typeName.en}
            </>
          }
          description={
            <span className="flex flex-wrap items-center gap-2">
              <RunStatusBadge status={run.status} />
              {run.qaVerdict && (
                <span
                  className="rounded-full border px-2 py-0.5 text-xs font-medium"
                  data-testid="report-qa-verdict"
                  data-verdict={run.qaVerdict}
                >
                  {t("qa")}: {tq(run.qaVerdict)}
                </span>
              )}
              <span>{tl(run.language === "ar" ? "ar" : "en")}</span>
              <span>
                {format.dateTime(new Date(run.finishedAt ?? run.createdAt), {
                  dateStyle: "medium",
                })}
              </span>
            </span>
          }
          actions={
            canEdit && (
              <>
                <Button variant="outline" asChild>
                  <Link href={`${base}/share`} data-testid="report-share">
                    {t("share.open")}
                  </Link>
                </Button>
                <Button asChild>
                  <Link href={`${base}/edit`} data-testid="report-edit">
                    {t("edit.open")}
                  </Link>
                </Button>
              </>
            )
          }
        />
        <div
          className="flex flex-wrap items-center gap-1 text-sm"
          data-testid="report-versions"
        >
          <span
            className="me-2 font-medium"
            data-testid="report-version"
            data-version={version.version}
          >
            {t("version", { n: version.version })}
          </span>
          {versions.length > 1 &&
            versions.map((v) => (
              <Link
                key={v.version}
                href={v.version === latest ? base : `${base}?v=${v.version}`}
                className={
                  v.version === version.version
                    ? "rounded-md bg-muted px-2.5 py-1 font-semibold"
                    : "rounded-md px-2.5 py-1 text-muted-foreground hover:bg-muted/60"
                }
                data-testid={`report-version-link-${v.version}`}
              >
                {v.version === 1 ? t("versionOriginal") : `v${v.version}`}
              </Link>
            ))}
        </div>
        {version.version > 1 && (
          <p
            className="text-sm text-violet-700 dark:text-violet-300"
            data-testid="report-edited-note"
          >
            {t("editedAfterQa")}
          </p>
        )}
        {version.version !== latest && (
          <p
            className="text-sm text-muted-foreground"
            data-testid="report-old-note"
          >
            {t("oldVersion")}
          </p>
        )}
        {run.qaVerdict && run.qaVerdict !== "pass" && (
          <p
            className="text-sm text-amber-700 dark:text-amber-300"
            data-testid="report-not-passed"
          >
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
      {!data && version.data != null && (
        <p
          className="text-sm text-muted-foreground"
          data-testid="report-bad-spec"
        >
          {t("badSpec")}
        </p>
      )}

      {narrative && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t("narrative")}</h2>
          <Narrative text={narrative} testId="report-narrative" lead />
        </section>
      )}

      {specialists.length > 0 && (
        <section
          className="flex flex-col gap-2"
          data-testid="report-specialists"
        >
          <h2 className="text-lg font-semibold">{t("specialists")}</h2>
          {specialists.map((s) => {
            const agent = s.stepKey.slice("spec:".length);
            return (
              <details
                key={s.id}
                className="rounded-lg border bg-card p-3"
                data-testid={`report-specialist-${agent}`}
              >
                <summary className="cursor-pointer text-sm font-medium">
                  {ta.has(agent) ? ta(agent) : agent}
                </summary>
                <div className="mt-3 flex flex-col gap-4">
                  <SpecialistVisuals data={s.data} />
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
