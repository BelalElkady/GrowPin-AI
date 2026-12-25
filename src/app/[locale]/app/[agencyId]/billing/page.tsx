import { getTranslations, setRequestLocale } from "next-intl/server";
import { PlanContact, PlanOffers, SubscriptionCard } from "@/components/billing/plan-offers";
import { UsageCard } from "@/components/plans/usage-card";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { getSubscription, listPlanOffers } from "@/lib/billing/queries";
import { getEntitlements, getStorage } from "@/lib/plans/queries";

export default async function PlanPage({ params }: { params: Promise<{ locale: string; agencyId: string }> }) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/billing`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, e, storage, offers, sub] = await Promise.all([
    getTranslations("plans"),
    getEntitlements(agencyId),
    getStorage(agencyId),
    listPlanOffers(),
    getSubscription(agencyId),
  ]);
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">{t("title")}</h1>
      {e ? <UsageCard e={e} storage={storage} /> : <p className="text-sm text-muted-foreground">{t("unavailable")}</p>}
      {sub && <SubscriptionCard sub={sub} />}
      <PlanOffers offers={offers} currentKey={e?.source === "grant" ? e.planKey : null} />
      <PlanContact agencyName={membership.agency.name} />
    </div>
  );
}
