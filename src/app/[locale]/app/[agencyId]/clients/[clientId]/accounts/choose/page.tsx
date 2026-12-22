import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ChoosePage } from "@/components/clients/connected-accounts";
import { isUuid } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { clientTabHref } from "@/lib/clients/tabs";

// Reached from /api/meta/callback/facebook when the person manages several Pages. The choice is
// theirs alone and lasts 10 minutes; `page_choice` returns ids and names, never the Page tokens.
export default async function ChoosePagePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string; clientId: string }>;
  searchParams: Promise<{ choice?: string | string[] }>;
}) {
  const { locale: rawLocale, agencyId, clientId } = await params;
  const { choice } = await searchParams;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const choiceId = typeof choice === "string" && isUuid(choice) ? choice : null;
  const { supabase } = await requireUser(
    locale,
    `/app/${agencyId}/clients/${clientId}/accounts/choose${choiceId ? `?choice=${choiceId}` : ""}`,
  );
  const expired = `/${locale}${clientTabHref(agencyId, clientId, "profile")}&account_error=expired_choice#client-accounts`;
  if (!choiceId || !isUuid(clientId)) redirect(expired);

  const { data } = await supabase.rpc("page_choice", { _id: choiceId });
  const row = data?.[0];
  if (!row || row.client_id !== clientId) redirect(expired);
  const pages = (Array.isArray(row.pages) ? row.pages : []).flatMap((p) =>
    p && typeof p === "object" && !Array.isArray(p) && typeof p.id === "string" && typeof p.name === "string"
      ? [{ id: p.id, name: p.name }]
      : [],
  );

  const t = await getTranslations("accounts");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader title={t("choosePage.title")} />
      <ChoosePage agencyId={agencyId} choiceId={choiceId} pages={pages} />
    </div>
  );
}
