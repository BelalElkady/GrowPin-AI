import { getTranslations, setRequestLocale } from "next-intl/server";
import { UsageCard } from "@/components/plans/usage-card";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { getEntitlements } from "@/lib/plans/queries";

export default async function PlanPage({ params }: { params: Promise<{ locale: string; agencyId: string }> }) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/billing`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, e] = await Promise.all([getTranslations("plans"), getEntitlements(agencyId)]);
  return (
    <div className="flex flex-col gap-6 p-6">
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      {e ? <UsageCard e={e} /> : <p className="text-sm text-muted-foreground">{t("unavailable")}</p>}
    </div>
  );
}
