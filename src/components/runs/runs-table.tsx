import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { PAGE_SIZE, runsQueryString, type RunFilters } from "@/lib/runs/filters";
import type { RunListRow } from "@/lib/runs/queries";
import { RunStatusBadge } from "./run-status-badge";

export function RunsTable({
  agencyId,
  rows,
  total,
  filters,
  typeNames,
}: {
  agencyId: string;
  rows: RunListRow[];
  total: number;
  filters: RunFilters;
  typeNames: Record<string, { en: string; ar: string }>;
}) {
  const t = useTranslations("runs.list");
  const tp = useTranslations("liveRuns");
  const tl = useTranslations("runs.languages");
  const format = useFormatter();
  const locale = useLocale();
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (page: number) => {
    const q = runsQueryString({ ...filters, page });
    return `/app/${agencyId}/runs${q ? `?${q}` : ""}`;
  };
  if (rows.length === 0)
    return (
      <p className="text-sm text-muted-foreground" data-testid="runs-empty">
        {t("empty")}
      </p>
    );
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
        <table className="w-full text-sm" data-testid="runs-table">
          <thead className="bg-muted/40 text-start text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("deliverable")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("client")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("status")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("progress")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("language")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("cost")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("started")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t transition-colors hover:bg-muted/40" data-testid={`run-row-${r.id}`}>
                <td className="px-4 py-3">
                  <Link href={`/app/${agencyId}/runs/${r.id}`} className="font-medium underline-offset-4 hover:underline" data-testid={`run-open-${r.id}`}>
                    {locale === "ar" ? (typeNames[r.typeKey]?.ar ?? r.typeKey) : (typeNames[r.typeKey]?.en ?? r.typeKey)}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <bdi>{r.clientName}</bdi>
                </td>
                <td className="px-4 py-3">
                  <RunStatusBadge status={r.status} />
                </td>
                <td className="px-4 py-3" data-testid={`run-progress-${r.id}`}>
                  {r.status === "queued" ? (
                    <span className="whitespace-nowrap text-xs text-muted-foreground">{tp("status.queued")}</span>
                  ) : r.progress && (
                    <div className="flex min-w-36 items-center gap-2">
                      <div
                        role="progressbar"
                        aria-label={t("progress")}
                        aria-valuemin={0}
                        aria-valuemax={r.progress.total ?? undefined}
                        aria-valuenow={r.progress.total ? r.progress.done : undefined}
                        className="h-1.5 w-20 overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className={
                            "h-full rounded-full " +
                            (r.status === "waiting_for_input" ? "bg-warning" : "bg-primary") +
                            (r.progress.total == null ? " w-1/4" : "")
                          }
                          style={r.progress.total == null ? undefined : { width: `${Math.round((r.progress.done / r.progress.total) * 100)}%` }}
                        />
                      </div>
                      <span className="whitespace-nowrap text-xs num text-muted-foreground">
                        {r.progress.total == null
                          ? tp("stepsUnknown")
                          : tp("steps", { done: r.progress.done, total: r.progress.total })}
                      </span>
                    </div>
                  )}
                </td>
                <td className="px-4 py-3">{tl(r.language === "ar" ? "ar" : "en")}</td>
                <td className="px-4 py-3" dir="ltr">
                  {format.number(r.costUsd, { style: "currency", currency: "USD", maximumFractionDigits: 4 })}
                </td>
                <td className="px-4 py-3">{format.dateTime(new Date(r.createdAt), { dateStyle: "medium", timeStyle: "short" })}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between text-sm text-muted-foreground" data-testid="runs-pager">
        <span>{t("page", { page: filters.page, pages, total })}</span>
        <span className="flex gap-4">
          {filters.page > 1 && (
            <Link href={link(filters.page - 1)} className="underline underline-offset-4" data-testid="runs-prev">
              {t("previous")}
            </Link>
          )}
          {filters.page < pages && (
            <Link href={link(filters.page + 1)} className="underline underline-offset-4" data-testid="runs-next">
              {t("next")}
            </Link>
          )}
        </span>
      </div>
    </div>
  );
}
