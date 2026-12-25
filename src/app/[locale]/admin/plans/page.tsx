import { getTranslations, setRequestLocale } from "next-intl/server";
import { PlansForm } from "@/components/admin/plans-form";
import { listPlans } from "@/lib/admin/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function AdminPlans({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale(resolveLocale((await params).locale));
  const [t, plans] = await Promise.all([getTranslations("admin.plans"), listPlans()]);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-3xl leading-tight font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <PlansForm plans={plans} />
    </div>
  );
}
