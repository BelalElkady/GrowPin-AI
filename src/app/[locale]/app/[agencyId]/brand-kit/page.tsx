import { getTranslations, setRequestLocale } from "next-intl/server";
import { BrandForm } from "@/components/brand/brand-form";
import { BrandPreview } from "@/components/brand/brand-preview";
import { isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { getBrandKit, type BrandKit } from "@/lib/brand/queries";

export default async function BrandKitPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/brand-kit`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, kit] = await Promise.all([getTranslations("brandKit"), getBrandKit(agencyId)]);
  const manager = isManager(membership.role);
  const shown: BrandKit = kit ?? {
    displayName: membership.agency.name,
    primaryColor: "#1f2937",
    accentColor: "#f5ef42",
    contactLine: "",
    footerText: "",
    logoLight: null,
    logoDark: null,
  };
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
        {!kit && <p className="text-sm text-muted-foreground" data-testid="brand-unset">{t("unset")}</p>}
      </div>
      {manager ? (
        <BrandForm agencyId={agencyId} defaults={shown} />
      ) : (
        <div className="grid gap-8 lg:grid-cols-2">
          <p className="text-sm text-muted-foreground" data-testid="brand-readonly">{t("readonly")}</p>
          <BrandPreview kit={shown} />
        </div>
      )}
    </div>
  );
}
