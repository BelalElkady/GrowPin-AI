import { useFormatter, useTranslations } from "next-intl";
import type { MarginReport } from "@/lib/admin/queries";

// Platform owner's view: AI cost against list-price revenue per agency. Names, plans and numbers
// only (README rule 7).
export function MarginView({ report }: { report: MarginReport }) {
  const t = useTranslations("admin.monitoring.margin");
  const format = useFormatter();
  const money = (n: number) => format.number(n, { style: "currency", currency: "USD", maximumFractionDigits: 2 });
  return (
    <section className="flex flex-col gap-3" data-testid="margin-report">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("note")}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["cost", t("cost"), report.cost],
          ["revenue", t("revenue"), report.revenue],
          ["margin", t("margin"), report.margin],
        ].map(([k, label, v]) => (
          <div key={k as string} className="flex flex-col gap-1 rounded-lg border p-4" data-testid={`margin-${k}`}>
            <span className="text-xs text-muted-foreground">{label as string}</span>
            <span className="text-2xl font-semibold" dir="ltr">{money(v as number)}</span>
          </div>
        ))}
      </div>
      <table className="w-full text-sm" data-testid="margin-table">
        <thead>
          <tr className="text-start text-muted-foreground">
            <th className="p-1 text-start font-medium">{t("agency")}</th>
            <th className="p-1 text-start font-medium">{t("plan")}</th>
            <th className="p-1 text-start font-medium">{t("runs")}</th>
            <th className="p-1 text-start font-medium">{t("cost")}</th>
            <th className="p-1 text-start font-medium">{t("revenue")}</th>
            <th className="p-1 text-start font-medium">{t("margin")}</th>
          </tr>
        </thead>
        <tbody>
          {report.rows.map((r, i) => (
            <tr key={i} className="border-t">
              <td className="p-1"><bdi>{r.agency}</bdi></td>
              <td className="p-1"><code>{r.plan}</code></td>
              <td className="p-1" dir="ltr">{r.runs}</td>
              <td className="p-1" dir="ltr">{money(r.cost)}</td>
              <td className="p-1" dir="ltr">{money(r.revenue)}</td>
              <td className={`p-1 ${r.margin < 0 ? "text-destructive" : ""}`} dir="ltr">{money(r.margin)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
