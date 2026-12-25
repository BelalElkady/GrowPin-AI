import { getTranslations, setRequestLocale } from "next-intl/server";
import { Panel } from "@/components/clients/panel";
import { ReportView } from "@/components/reports/report-view";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { canWrite } from "@/lib/agency/permissions";
import { metaAccess, readMetaEnv } from "@/lib/meta/env";
import { calendarPostState } from "@/lib/posts/queries";
import { listReportVersions, pickVersion } from "@/lib/reports/queries";
import { getRunDetail } from "@/lib/runs/queries";

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string; runId: string }>;
  searchParams: Promise<{ v?: string | string[] }>;
}) {
  const { locale: rawLocale, agencyId, runId } = await params;
  const { v } = await searchParams;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/runs/${runId}/report`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, run] = await Promise.all([
    getTranslations("reports"),
    getRunDetail(runId),
  ]);
  // Same access as the run page: RLS hides runs of clients the user cannot see.
  if (!run || run.agencyId !== agencyId)
    return (
      <Panel
        testId="report-not-found"
        title={t("notFoundTitle")}
        body={t("notFoundBody")}
        backHref={`/app/${agencyId}/runs`}
        backLabel={t("backToRuns")}
      />
    );
  if (!run.result)
    return (
      <Panel
        testId="report-not-ready"
        title={t("notReadyTitle")}
        body={t("notReadyBody")}
        backHref={`/app/${agencyId}/runs/${run.id}`}
        backLabel={t("backToRun")}
      />
    );
  const canEdit = canWrite(membership.role);
  const [versions, calendarPosts] = await Promise.all([listReportVersions(run), canEdit ? calendarPostState(run.id) : null]);
  return (
    <ReportView
      run={run}
      agencyId={agencyId}
      version={pickVersion(versions, v)}
      versions={versions}
      canEdit={canEdit}
      calendarPosts={calendarPosts}
      metaAccess={metaAccess(readMetaEnv(process.env), agencyId)}
    />
  );
}
