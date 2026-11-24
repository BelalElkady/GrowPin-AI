import { getTranslations, setRequestLocale } from "next-intl/server";
import { ClientForm } from "@/components/clients/client-form";
import { Panel } from "@/components/clients/panel";
import { canWrite } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function NewClientPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/clients/new`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const t = await getTranslations("clients");

  if (!canWrite(membership.role))
    return (
      <Panel
        testId="not-allowed"
        title={t("notAllowedTitle")}
        body={t("notAllowedBody")}
        backHref={`/app/${agencyId}/clients`}
        backLabel={t("backToList")}
      />
    );

  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">{t("newTitle")}</h1>
      <ClientForm mode="create" agencyId={agencyId} />
    </div>
  );
}
