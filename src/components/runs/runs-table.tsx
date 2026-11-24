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
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm" data-testid="runs-table">
          <thead className="bg-muted/40 text-start text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 text-start font-medium">{t("deliverable")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("client")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("status")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("language")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("cost")}</th>
              <th className="px-4 py-3 text-start font-medium">{t("started")}</th>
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
