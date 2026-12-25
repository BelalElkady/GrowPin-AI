import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { ReportListRow } from "@/lib/runs/queries";

export function ReportsTable({
  agencyId,
  rows,
  page,
  pages,
  typeNames,
}: {
  agencyId: string;
  rows: ReportListRow[];
  page: number;
  pages: number;
  typeNames: Record<string, { en: string; ar: string }>;
}) {
  const t = useTranslations("deliverables");
  const tq = useTranslations("runs.verdict");
  const tl = useTranslations("runs.languages");
  const format = useFormatter();
  const locale = useLocale();
  if (rows.length === 0)
    return (
      <p className="text-sm text-muted-foreground" data-testid="deliverables-empty">
        {t("empty")}
      </p>
    );
  const href = (p: number) => `/app/${agencyId}/deliverables${p > 1 ? `?page=${p}` : ""}`;
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm" data-testid="deliverables-table">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("deliverable")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("client")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("quality")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("language")}</th>
              <th className="px-4 py-3 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("finished")}</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t transition-colors hover:bg-muted/40" data-testid={`deliverable-row-${r.id}`}>
                <td className="px-4 py-3 font-medium">{locale === "ar" ? (typeNames[r.typeKey]?.ar ?? r.typeKey) : (typeNames[r.typeKey]?.en ?? r.typeKey)}</td>
                <td className="px-4 py-3">
                  <bdi>{r.clientName}</bdi>
                </td>
                <td className="px-4 py-3">{r.qaVerdict ? tq(r.qaVerdict) : ""}</td>
                <td className="px-4 py-3">{tl(r.language === "ar" ? "ar" : "en")}</td>
                <td className="px-4 py-3">{r.finishedAt ? format.dateTime(new Date(r.finishedAt), { dateStyle: "medium" }) : ""}</td>
                <td className="px-4 py-3 text-end">
                  <Link href={`/app/${agencyId}/runs/${r.id}/report`} className="font-medium underline underline-offset-4" data-testid={`deliverable-open-${r.id}`}>
                    {t("open")}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <nav className="flex items-center gap-3 text-sm" aria-label={t("pages")}>
          {page > 1 && (
            <Link href={href(page - 1)} className="underline underline-offset-4">
              {t("previous")}
            </Link>
          )}
          <span>{t("pageOf", { page, pages })}</span>
          {page < pages && (
            <Link href={href(page + 1)} className="underline underline-offset-4">
              {t("next")}
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
