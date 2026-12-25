import { useFormatter, useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/app-shell/page-header";
import { AddFromCalendar } from "@/components/posts/add-from-calendar";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { clientTabHref } from "@/lib/clients/tabs";
import { getDirection } from "@/lib/i18n/direction";
import { reportParts } from "@/lib/runs/departments";
import type { RunDetail } from "@/lib/runs/queries";
import type { MetaAccess } from "@/lib/meta/env";
import { linksOnly, noneConnected, reportChecks } from "@/lib/reports/account-check";
import { parseReportData } from "@/lib/reports/model";
import { calendarPlatforms } from "@/lib/runs/reads-accounts";
import type { ReportVersion } from "@/lib/reports/queries";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { DownloadPanel } from "@/components/share/download-panel";
import { hasArticles, hasPosts } from "@/lib/reports/calendar";
import ar from "../../../messages/ar.json";
import { AccountCheckVisibility } from "./account-check-visibility";
import { ArabicReport } from "./arabic-report";
import { ReportSections, type ReportSectionsProps } from "./report-sections";

// What ArabicReport needs of the Arabic messages.
const ARABIC = { common: ar.common, reports: ar.reports, runs: { agents: ar.runs.agents }, share: ar.share, errors: ar.errors };

// The report page (spec 7.6). Read-only; every reader who can see the run sees it.
export function ReportView({
  run,
  agencyId,
  version,
  versions,
  canEdit,
  calendarPosts,
  metaAccess,
}: {
  run: RunDetail;
  agencyId: string;
  version: ReportVersion;
  versions: ReportVersion[];
  canEdit: boolean;
  // What was already added to the content calendar, for someone who may add.
  calendarPosts: { version: number; added: number[]; earlierVersion: number } | null;
  metaAccess: MetaAccess;
}) {
  const t = useTranslations("reports");
  const teb = useTranslations("eyebrow");
  const tq = useTranslations("runs.verdict");
  const tl = useTranslations("runs.languages");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  const data = parseReportData({ data: version.data });
  const latest = versions[versions.length - 1].version;
  const base = `/app/${agencyId}/runs/${run.id}/report`;
  const language = run.language === "ar" ? "ar" : "en";
  // An Arabic report reads RTL, in Arabic, whatever the app's language; any other report
  // follows the app, as its headings are the app's.
  const reading = language === "ar" ? "ar" : locale;
  const checks = reportChecks(run.steps);
  // Posts are made from the run's own calendar, whichever version is being read: edits never change it.
  const entries = parseReportData(run.result)?.calendar ?? [];
  // A calendar from before channels mixes platforms, which a post cannot.
  const canBecomePosts = entries.length > 0 && entries.every((e) => e.channel_key);
  const isCalendar = run.typeKey === "content_calendar";
  const channels = entries.map((e) => e.channel_key);
  const onlyLinks = linksOnly({ socialLinks: run.socialLinks, isCalendar, channels, managers: run.plan?.managers }, checks);
  // Connecting helps only where GrowPin can read the channel.
  const canConnect = metaAccess === "open" && (!isCalendar || channels.some((c) => calendarPlatforms(c ?? null).length > 0));
  const sections: ReportSectionsProps = {
    accountChecks: {
      checks,
      linksOnly: onlyLinks ? { canConnect } : null,
      noneConnected: noneConnected(run.plan?.accounts, metaAccess),
      clientHref: `/${locale}${clientTabHref(agencyId, run.clientId, "profile", "client-accounts")}`,
    },
    data,
    unreadable: !data && version.data != null,
    narrative: version.narrative,
    specialists: reportParts(run.steps),
    qaIssues: run.qaIssues.map((i) => ({ severity: i.severity, location: i.location, problem: i.problem })),
    // Adding to the content calendar, then the posts of the version being read, downloaded from the
    // calendar itself.
    calendarActions: canEdit ? (
      <>
        {calendarPosts && canBecomePosts && run.qaVerdict !== "blocked" && (
          <AddFromCalendar runId={run.id} entries={entries.map((e) => ({ date: e.date, topic: e.topic }))} qaVerdict={run.qaVerdict} boardHref={`/${locale}${clientTabHref(agencyId, run.clientId, "content")}`} {...calendarPosts} />
        )}
        <div data-testid="report-download">
          <DownloadPanel
            runId={run.id}
            versions={[version.version]}
            qaVerdict={run.qaVerdict}
            calendarVersions={hasPosts(data?.calendar ?? []) ? [version.version] : []}
            articleVersions={hasArticles(data?.calendar ?? []) ? [version.version] : []}
            deck={false}
          />
        </div>
      </>
    ) : undefined,
  };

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
          eyebrow={teb("report")}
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
              <span>{tl(language)}</span>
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
        {canEdit && checks.some((c) => c.status === "checked") && <AccountCheckVisibility runId={run.id} visible={run.accountCheckVisible} />}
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
            className="text-sm text-amber-800 dark:text-amber-300"
            data-testid="report-not-passed"
          >
            {t(run.qaVerdict === "not_checked" ? "notChecked" : "notPassed")}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-6" dir={getDirection(reading)} lang={reading} data-testid="report-body">
        {reading === locale ? <ReportSections {...sections} /> : <ArabicReport messages={ARABIC} {...sections} />}
      </div>
    </div>
  );
}
