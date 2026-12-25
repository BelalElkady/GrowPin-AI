import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BrandForm } from "@/components/brand/brand-form";
import { BrandPreview } from "@/components/brand/brand-preview";
import { isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type BrandKit, defaultBrandKit, getBrandKit } from "@/lib/brand/queries";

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
  const shown: BrandKit = kit ?? defaultBrandKit(membership.agency.name);
  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader
        eyebrow={teb("brandKit")}
        title={t("title")}
        description={
          <>
            <p>{t("intro")}</p>
            {!kit && <p data-testid="brand-unset">{t("unset")}</p>}
          </>
        }
      />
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
