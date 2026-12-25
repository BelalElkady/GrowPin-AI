import { getTranslations, setRequestLocale } from "next-intl/server";
import { StatsView } from "@/components/admin/stats-view";
import { MarginView } from "@/components/admin/margin-view";
import { WorkerStatusView } from "@/components/admin/worker-status";
import { getMarginReport, getRunStats, getWorkerStatus } from "@/lib/admin/queries";
import { statsDays } from "@/lib/admin/validate";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function AdminMonitoring({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  setRequestLocale(resolveLocale((await params).locale));
  const days = statsDays((await searchParams).days);
  const [t, stats, margin, worker] = await Promise.all([
    getTranslations("admin.monitoring"),
    getRunStats(days),
    getMarginReport(days),
    getWorkerStatus(),
  ]);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-3xl leading-tight font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      {worker && <WorkerStatusView status={worker} />}
      {stats ? <StatsView stats={stats} days={days} /> : <p className="text-sm text-muted-foreground">{t("unavailable")}</p>}
      {margin && <MarginView report={margin} />}
    </div>
  );
}
