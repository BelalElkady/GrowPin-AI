import { getTranslations, setRequestLocale } from "next-intl/server";
import { Panel } from "@/components/clients/panel";
import { SetupBasics } from "@/components/projects/setup/setup-basics";
import { SetupShell } from "@/components/projects/setup/setup-shell";
import { canWrite } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { COUNTRY_CODES } from "@/lib/knowledge/values";

export default async function NewClientPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/projects/new`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const t = await getTranslations("clients");

  if (!canWrite(membership.role))
    return (
      <Panel
        testId="not-allowed"
        title={t("notAllowedTitle")}
        body={t("notAllowedBody")}
        backHref={`/app/${agencyId}/projects`}
        backLabel={t("backToList")}
      />
    );

  return (
    <SetupShell agencyId={agencyId} project={null} step="basics" furthest={1}>
      <SetupBasics agencyId={agencyId} project={null} country={COUNTRY_CODES.find((c) => c === membership.agency.country) ?? ""} />
    </SetupShell>
  );
}
