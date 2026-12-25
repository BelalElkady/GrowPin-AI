import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Panel } from "@/components/clients/panel";
import { ReportEditor } from "@/components/reports/report-editor";
import { Link } from "@/i18n/navigation";
import { canWrite } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { editsFromReport } from "@/lib/reports/edit";
import { emptyReport, parseReportData } from "@/lib/reports/model";
import { listReportVersions } from "@/lib/reports/queries";
import { getRunDetail } from "@/lib/runs/queries";

export default async function EditReportPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string; runId: string }>;
}) {
  const { locale: rawLocale, agencyId, runId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/runs/${runId}/report/edit`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, run] = await Promise.all([
    getTranslations("reports"),
    getRunDetail(runId),
  ]);
  const back = `/app/${agencyId}/runs/${runId}/report`;
  if (!run || run.agencyId !== agencyId || !run.result)
    return (
      <Panel
        testId="report-not-found"
        title={t("notFoundTitle")}
        body={t("notFoundBody")}
        backHref={`/app/${agencyId}/runs`}
        backLabel={t("backToRuns")}
      />
    );
  // Viewers read; only editors get the form (the database checks again on save).
  if (!canWrite(membership.role))
    return (
      <Panel
        testId="report-edit-denied"
        title={t("edit.deniedTitle")}
        body={t("edit.deniedBody")}
        backHref={back}
        backLabel={t("backToReport")}
      />
    );

  const versions = await listReportVersions(run);
  const latest = versions[versions.length - 1];
  const data = parseReportData({ data: latest.data });
  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <div className="flex flex-col gap-1">
        <Link
          href={back}
          className="text-sm text-muted-foreground underline underline-offset-4"
        >
          {t("backToReport")}
        </Link>
        <PageHeader eyebrow={teb("edit")} title={t("edit.title")} />
      </div>
      <ReportEditor
        runId={run.id}
        agencyId={agencyId}
        baseVersion={latest.version}
        initial={{
          narrative: latest.narrative,
          ...editsFromReport(data ?? emptyReport()),
        }}
      />
    </div>
  );
}
