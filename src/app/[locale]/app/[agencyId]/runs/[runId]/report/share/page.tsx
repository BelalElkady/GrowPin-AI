import { getTranslations, setRequestLocale } from "next-intl/server";
import { Panel } from "@/components/clients/panel";
import { PdfPanel } from "@/components/share/pdf-panel";
import { ShareManager } from "@/components/share/share-manager";
import { Link } from "@/i18n/navigation";
import { canWrite } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { getBrandKit } from "@/lib/brand/queries";
import { listReportVersions } from "@/lib/reports/queries";
import { listPdfExports } from "@/lib/pdf/queries";
import { getRunDetail } from "@/lib/runs/queries";
import { listShareLinks } from "@/lib/share/queries";

export default async function SharePage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string; runId: string }>;
}) {
  const { locale: rawLocale, agencyId, runId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/runs/${runId}/report/share`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, tr, run] = await Promise.all([
    getTranslations("share"),
    getTranslations("reports"),
    getRunDetail(runId),
  ]);
  const back = `/app/${agencyId}/runs/${runId}/report`;
  if (!run || run.agencyId !== agencyId || !run.result)
    return (
      <Panel
        testId="report-not-found"
        title={tr("notFoundTitle")}
        body={tr("notFoundBody")}
        backHref={`/app/${agencyId}/runs`}
        backLabel={tr("backToRuns")}
      />
    );
  if (!canWrite(membership.role))
    return (
      <Panel
        testId="share-denied"
        title={t("deniedTitle")}
        body={t("deniedBody")}
        backHref={back}
        backLabel={tr("backToReport")}
      />
    );

  const [kit, versions, links, exports] = await Promise.all([
    getBrandKit(agencyId),
    listReportVersions(run),
    listShareLinks(runId),
    listPdfExports(runId),
  ]);
  if (!kit)
    return (
      <Panel
        testId="share-needs-brand"
        title={t("needsBrandTitle")}
        body={t("needsBrandBody")}
        backHref={`/app/${agencyId}/brand-kit`}
        backLabel={t("openBrandKit")}
      />
    );
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <div className="flex flex-col gap-1">
        <Link href={back} className="text-sm text-muted-foreground underline underline-offset-4">
          {tr("backToReport")}
        </Link>
        <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <ShareManager
        runId={run.id}
        language={run.language}
        siteUrl={process.env.NEXT_PUBLIC_SITE_URL ?? ""}
        versions={versions.map((v) => v.version)}
        qaVerdict={run.qaVerdict}
        links={links}
      />
      <PdfPanel runId={run.id} versions={versions.map((v) => v.version)} qaVerdict={run.qaVerdict} exports={exports} />
    </div>
  );
}
