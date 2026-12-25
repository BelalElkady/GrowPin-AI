// The body of the agency's report page. No "use client" here on purpose: it renders on the server in
// the app's language, and in the browser inside ArabicReport when the report's language differs.
// Everything it is given is therefore plain data.
import { useTranslations } from "next-intl";
import type { AccountCheck } from "@/lib/reports/account-check";
import { parseReportData, splitMetrics, type ReportData } from "@/lib/reports/model";
import { AccountCheckSection, LinksOnlyNote, NoAccountConnected } from "./account-check-section";
import { Activities } from "./activities";
import { CalendarPosts } from "./calendar-posts";
import { ChartGrid } from "./chart-card";
import { EvidencePanel } from "./evidence-panel";
import { KpiTiles, MetricList } from "./kpi-tiles";
import { Narrative } from "./narrative";
import { CalendarView, Roadmap } from "./roadmap";

export type ReportSectionsProps = {
  data: ReportData | null;
  // The saved figures exist but could not be read.
  unreadable: boolean;
  narrative: string;
  specialists: { id: string; agent: string; narrative: string; data: unknown }[];
  qaIssues: { severity: string; location: string; problem: string }[];
  // The calendar's downloads, for someone who may take them.
  calendarActions?: React.ReactNode;
  // What the account checks read, with the client page to send a skip to. `noneConnected` is a plan that
  // looked for accounts and found none. `linksOnly` is work made from links to the social pages alone; its
  // note says what "nothing connected" would.
  accountChecks?: { checks: AccountCheck[]; noneConnected: boolean; linksOnly: { canConnect: boolean } | null; clientHref: string };
};

// The skips that say no more than the note on links does.
const NOT_CONNECTED = new Set<AccountCheck["reason"]>(["no_account", "not_configured"]);

// The figures and charts a specialist produced, shown inside its own section.
function SpecialistVisuals({ data }: { data: unknown }) {
  const d = parseReportData({ data });
  if (!d || (d.metrics.length === 0 && d.charts.length === 0)) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="specialist-visuals">
      <KpiTiles metrics={d.metrics.slice(0, 4)} scope="specialist" />
      <ChartGrid charts={d.charts} scope="specialist" />
    </div>
  );
}

// Headline figures, charts and the roadmap first, then the narrative, the specialists' sections and
// the QA findings (spec 7.6).
export function ReportSections({ data, unreadable, narrative, specialists, qaIssues, calendarActions, accountChecks }: ReportSectionsProps) {
  const t = useTranslations("reports");
  const ta = useTranslations("runs.agents");
  const { tiles, rest } = splitMetrics(data?.metrics ?? []);
  return (
    <>
      {data && <KpiTiles metrics={tiles} />}
      {data && <ChartGrid charts={data.charts} testId="report-charts" />}
      {data && <Roadmap items={data.roadmap} />}
      {data && <Activities data={data} />}
      {accountChecks?.linksOnly && <LinksOnlyNote clientHref={accountChecks.linksOnly.canConnect ? accountChecks.clientHref : null} />}
      {accountChecks?.checks.filter((c) => !(accountChecks.linksOnly && NOT_CONNECTED.has(c.reason))).map((c) => (
        <AccountCheckSection key={c.platform} check={c} audience="agency" clientHref={accountChecks.clientHref} named={accountChecks.checks.length > 1} />
      ))}
      {accountChecks?.noneConnected && !accountChecks.linksOnly && <NoAccountConnected clientHref={accountChecks.clientHref} />}
      {data && <CalendarView items={data.calendar} />}
      {data && <CalendarPosts items={data.calendar} actions={calendarActions} />}
      {data && <MetricList metrics={rest} />}
      {data && <EvidencePanel data={data} />}
      {unreadable && (
        <p className="text-sm text-muted-foreground" data-testid="report-bad-spec">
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
        <section className="flex flex-col gap-2" data-testid="report-specialists">
          <h2 className="text-lg font-semibold">{t("specialists")}</h2>
          {specialists.map((s) => (
            <details key={s.id} className="rounded-lg border bg-card p-3" data-testid={`report-specialist-${s.agent}`}>
              <summary className="cursor-pointer text-sm font-medium">{ta.has(s.agent) ? ta(s.agent) : s.agent}</summary>
              <div className="mt-3 flex flex-col gap-4">
                <SpecialistVisuals data={s.data} />
                <Narrative text={s.narrative} />
              </div>
            </details>
          ))}
        </section>
      )}

      {qaIssues.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="report-qa-issues">
          <h2 className="text-lg font-semibold">{t("qaFindings")}</h2>
          <ul className="list-disc ps-5 text-sm text-muted-foreground">
            {qaIssues.map((i, n) => (
              <li key={n}>
                [{i.severity}] <bdi>{i.location}</bdi>: <bdi>{i.problem}</bdi>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
