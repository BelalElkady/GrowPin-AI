import { useTranslations } from "next-intl";
import { BrandHeader } from "@/components/brand/brand-preview";
import { ChartCard } from "@/components/reports/chart-card";
import { OriginTag } from "@/components/reports/origin-tag";
import type { ReportChart, Origin } from "@/lib/reports/model";

// A sample report as a client sees it: light page, the agency's brand, and the origin of every
// figure. It uses the real chart and tag components, so the picture is the product.
export function ReportPreview() {
  const t = useTranslations("landing.sample");
  const tiles: { label: string; value: string; origin: Origin }[] = [
    { label: t("kpi1"), value: "140", origin: "client_data" },
    { label: t("kpi2"), value: "320", origin: "target" },
    { label: t("kpi3"), value: "—", origin: "unknown" },
  ];
  const chart: ReportChart = {
    type: "bar",
    title: t("chart"),
    series: [{ name: t("chart"), origin: "assumption", points: [{ label: t("search"), value: 40 }, { label: t("social"), value: 30 }, { label: t("seo"), value: 20 }] }],
  };
  return (
    <div className="relative" data-testid="landing-preview">
      <div aria-hidden className="absolute inset-0 translate-x-3 translate-y-3 rounded-2xl bg-primary rtl:-translate-x-3" />
      <div className="light mock-grey relative overflow-hidden rounded-2xl border bg-background text-foreground shadow-2xl">
        <BrandHeader kit={{ displayName: t("agency"), primaryColor: "#1f2937", logoLight: null }} plain />
        <div className="flex flex-col gap-4 p-5">
          <div>
            <p className="text-sm text-muted-foreground"><bdi>{t("client")}</bdi></p>
            <p className="text-lg font-bold">{t("plan")}</p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {tiles.map((x) => (
              <div key={x.label} className="flex flex-col gap-1 rounded-lg border bg-card p-2.5">
                <span className="text-[11px] leading-tight text-muted-foreground">{x.label}</span>
                <span className="text-xl font-bold" dir="ltr">{x.value}</span>
                <span><OriginTag origin={x.origin} audience="client" /></span>
              </div>
            ))}
          </div>
          <ChartCard chart={chart} audience="client" />
        </div>
      </div>
    </div>
  );
}
