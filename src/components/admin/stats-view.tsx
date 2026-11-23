import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { RunStats } from "@/lib/admin/queries";

function Tile({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border p-4" data-testid={testId}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold" dir="ltr">{value}</span>
    </div>
  );
}

// Platform-wide numbers only: counts, statuses, costs and names. Never client data or outputs.
export function StatsView({ stats, days }: { stats: RunStats; days: number }) {
  const t = useTranslations("admin.monitoring");
  const ts = useTranslations("runs.status");
  const tv = useTranslations("runs.verdict");
  const format = useFormatter();
  const money = (n: number) => format.number(n, { style: "currency", currency: "USD", maximumFractionDigits: 4 });
  return (
    <div className="flex flex-col gap-6">
      <nav className="flex gap-3 text-sm" aria-label={t("period")}>
        {[7, 30, 90].map((d) => (
          <Link
            key={d}
            href={`/admin/monitoring?days=${d}`}
            data-testid={`period-${d}`}
            aria-current={d === days ? "page" : undefined}
            className={d === days ? "font-semibold underline underline-offset-4" : "text-muted-foreground underline-offset-4 hover:underline"}
          >
            {t("lastDays", { count: d })}
          </Link>
        ))}
      </nav>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile testId="tile-runs" label={t("runs")} value={String(stats.runs_total)} />
        <Tile testId="tile-failed" label={t("failedRate")} value={`${Math.round(stats.failed_rate * 1000) / 10}%`} />
        <Tile testId="tile-cost" label={t("cost")} value={money(stats.cost_total)} />
        <Tile testId="tile-avg" label={t("avgCost")} value={money(stats.avg_cost_per_run)} />
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <section className="flex flex-col gap-2" data-testid="stats-status">
          <h2 className="text-lg font-semibold">{t("byStatus")}</h2>
          <ul className="text-sm">
            {Object.entries(stats.runs_by_status).map(([k, n]) => (
              <li key={k} className="flex justify-between border-b py-1"><span>{ts.has(k) ? ts(k) : k}</span><span dir="ltr">{n}</span></li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-2" data-testid="stats-verdicts">
          <h2 className="text-lg font-semibold">{t("byVerdict")}</h2>
          <ul className="text-sm">
            {Object.entries(stats.qa_verdicts).map(([k, n]) => (
              <li key={k} className="flex justify-between border-b py-1"><span>{tv.has(k) ? tv(k) : k}</span><span dir="ltr">{n}</span></li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-2" data-testid="stats-models">
          <h2 className="text-lg font-semibold">{t("byModel")}</h2>
          <ul className="text-sm">
            {stats.cost_by_model.map((m) => (
              <li key={m.model} className="flex justify-between border-b py-1"><code dir="ltr">{m.model}</code><span dir="ltr">{money(m.cost)} · {m.calls}</span></li>
            ))}
          </ul>
        </section>
        <section className="flex flex-col gap-2" data-testid="stats-agencies">
          <h2 className="text-lg font-semibold">{t("byAgency")}</h2>
          <ul className="text-sm">
            {stats.cost_by_agency.map((a) => (
              <li key={a.agency} className="flex justify-between border-b py-1"><bdi>{a.agency}</bdi><span dir="ltr">{money(a.cost)} · {a.runs}</span></li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
