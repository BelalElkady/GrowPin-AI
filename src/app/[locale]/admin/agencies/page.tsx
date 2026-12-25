import { getTranslations, setRequestLocale } from "next-intl/server";
import { AgenciesTable } from "@/components/admin/agencies-table";
import { listAgenciesAdmin, listPlans } from "@/lib/admin/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function AdminAgencies({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  setRequestLocale(locale);
  const [t, agencies, plans] = await Promise.all([getTranslations("admin.agencies"), listAgenciesAdmin(), listPlans()]);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-3xl leading-tight font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <AgenciesTable
        agencies={agencies}
        plans={plans.filter((p) => p.active).map((p) => ({ key: p.key, name: locale === "ar" ? p.name_ar : p.name_en }))}
      />
    </div>
  );
}
