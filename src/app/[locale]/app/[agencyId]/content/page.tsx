import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ContentSection } from "@/components/posts/content-section";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function ContentPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/content`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const t = await getTranslations("content");
  const teb = await getTranslations("eyebrow");

  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader eyebrow={teb("content")} title={t("title")} description={t("subtitle")} />
      <ContentSection membership={membership} searchParams={await searchParams} />
    </div>
  );
}
