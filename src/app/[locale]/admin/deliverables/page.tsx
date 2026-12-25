import { getTranslations, setRequestLocale } from "next-intl/server";
import { DeliverableTypesForm } from "@/components/admin/deliverable-types-form";
import { listAgents } from "@/lib/admin/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { listDeliverableTypes } from "@/lib/runs/queries";

export default async function AdminDeliverables({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: rawLocale } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const [t, types, agents] = await Promise.all([getTranslations("admin.deliverables"), listDeliverableTypes(false), listAgents()]);
  const specialists = agents
    .filter((a) => a.kind === "specialist")
    .map((a) => ({ key: a.key, name: locale === "ar" ? a.name_ar : a.name_en, active: a.active }));
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-3xl leading-tight font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <DeliverableTypesForm types={types} specialists={specialists} />
    </div>
  );
}
