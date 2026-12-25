import { useFormatter, useLocale, useTranslations } from "next-intl";
import { BrandFooter, BrandHeader } from "@/components/brand/brand-preview";
import { AccountCheckSection } from "@/components/reports/account-check-section";
import { Activities } from "@/components/reports/activities";
import { CalendarPosts } from "@/components/reports/calendar-posts";
import { ChartGrid } from "@/components/reports/chart-card";
import { ClientLimitations } from "@/components/reports/client-limitations";
import { KpiTiles, MetricList } from "@/components/reports/kpi-tiles";
import { Narrative } from "@/components/reports/narrative";
import { CalendarView, Roadmap } from "@/components/reports/roadmap";
import { parseReportData, splitMetrics } from "@/lib/reports/model";
import type { SharedReport } from "@/lib/share/queries";
import { SharedThemeShell } from "./shared-theme-shell";

// On paper the last block holds room for the agency's contact line below it, so the line never sits
// alone on a last page (Chromium does not honour `break-before: avoid` there).
const KEEP_FOOTER = "print:-mb-24 print:break-inside-avoid print:pb-24";

// What an agency's client sees: always a light page, the agency's own brand, no GrowPin
// branding, and none of the agency's internals (QA, edit marks, cost, other reports).
export function SharedReportView({ shared }: { shared: SharedReport }) {
  const t = useTranslations("reports");
  const ts = useTranslations("share.public");
  const ta = useTranslations("runs.agents");
  const locale = useLocale();
  const format = useFormatter();
  const data = parseReportData({ data: shared.data });
  const { tiles, rest } = splitMetrics(data?.metrics ?? []);
  const b = shared.brand;

  return (
    <SharedThemeShell label={ts("theme")} testId="shared-report">
      <BrandHeader kit={{ displayName: b.display_name, primaryColor: b.primary_color, logoLight: b.logo_light }} />
      <main className="mx-auto flex max-w-5xl flex-col gap-6 p-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold text-(--brand) dark:text-foreground" style={{ "--brand": b.primary_color } as React.CSSProperties}>
            {shared.client_name ? <bdi>{shared.client_name}</bdi> : null}
            {shared.client_name ? " · " : ""}
            {locale === "ar" ? shared.type.ar : shared.type.en}
          </h1>
          <p className="text-sm text-muted-foreground">{format.dateTime(new Date(shared.date), { dateStyle: "long" })}</p>
        </div>

        {data && <KpiTiles metrics={tiles} audience="client" />}
        {data && <ChartGrid charts={data.charts} audience="client" />}
        {data && <Roadmap items={data.roadmap} />}
        {data && <Activities data={data} audience="client" />}
        {shared.account_checks.map((c) => (
          <AccountCheckSection key={c.platform} check={c} audience="client" />
        ))}
        {data && <CalendarView items={data.calendar} />}
        {data && <CalendarPosts items={data.calendar} audience="client" />}
        {data && <MetricList metrics={rest} audience="client" />}
        {shared.narrative && (
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">{t("narrative")}</h2>
            <Narrative text={shared.narrative} testId="shared-narrative" />
          </section>
        )}
        {data && (
          <div className={shared.appendices.length ? undefined : KEEP_FOOTER}>
            <ClientLimitations data={data} />
          </div>
        )}
        {shared.appendices.length > 0 && (
          <section className="flex flex-col gap-2" data-testid="shared-appendices">
            <h2 className="text-lg font-semibold">{ts("appendices")}</h2>
            {shared.appendices.map((a, i) => (
              <div key={a.agent} className={i === shared.appendices.length - 1 ? KEEP_FOOTER : undefined}>
                <details className="rounded-lg border bg-card p-3">
                  <summary className="cursor-pointer text-sm font-medium">{ta.has(a.agent) ? ta(a.agent) : a.agent}</summary>
                  <div className="mt-2">
                    <Narrative text={a.narrative} />
                  </div>
                </details>
              </div>
            ))}
          </section>
        )}
      </main>
      <BrandFooter kit={{ contactLine: b.contact_line, footerText: b.footer_text }} tone="theme" />
    </SharedThemeShell>
  );
}
