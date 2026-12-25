import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { AccountSignInDone } from "@/components/clients/account-sign-in";
import { isUuid } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { accountsDoneHref, connectErrorOf } from "@/lib/meta/links";

// Where the tab of a Facebook sign-in ends, connected or not. It shows only how it ended.
export default async function AccountsDonePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string; clientId: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const { locale: rawLocale, agencyId, clientId } = await params;
  const error = connectErrorOf((await searchParams).error);
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  if (!isUuid(agencyId) || !isUuid(clientId)) notFound();
  await requireUser(locale, accountsDoneHref(agencyId, clientId, error ?? undefined));
  const t = await getTranslations("accounts.done");
  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader eyebrow={teb("project")} title={t(error ? "failed" : "title")} />
      <AccountSignInDone agencyId={agencyId} clientId={clientId} error={error} />
    </div>
  );
}
