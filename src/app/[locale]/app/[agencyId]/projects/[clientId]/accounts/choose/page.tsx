import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ChoosePage } from "@/components/clients/connected-accounts";
import { isUuid } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { accountsHref } from "@/lib/projects/setup";

// Reached from /api/meta/callback/facebook when the person manages several Pages. The choice is
// theirs alone and lasts 10 minutes; `page_choice` returns ids, names and linked Instagram accounts, never the Page tokens.
export default async function ChoosePagePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string; clientId: string }>;
  searchParams: Promise<{ choice?: string | string[]; from?: string | string[] }>;
}) {
  const { locale: rawLocale, agencyId, clientId } = await params;
  const { choice, from: rawFrom } = await searchParams;
  const from = rawFrom === "setup" ? "setup" : "profile";
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const choiceId = typeof choice === "string" && isUuid(choice) ? choice : null;
  const { supabase } = await requireUser(
    locale,
    `/app/${agencyId}/projects/${clientId}/accounts/choose${choiceId ? `?choice=${choiceId}${from === "setup" ? "&from=setup" : ""}` : ""}`,
  );
  const expired = `/${locale}${accountsHref(agencyId, clientId, from, "expired_choice")}`;
  if (!choiceId || !isUuid(clientId)) redirect(expired);

  const { data } = await supabase.rpc("page_choice", { _id: choiceId });
  const row = data?.[0];
  if (!row || row.client_id !== clientId) redirect(expired);
  const pages = (Array.isArray(row.pages) ? row.pages : []).flatMap((p) =>
    p && typeof p === "object" && !Array.isArray(p) && typeof p.id === "string" && typeof p.name === "string"
      ? [{ id: p.id, name: p.name, instagram: instagramHandle(p.instagram) }]
      : [],
  );

  const t = await getTranslations("accounts");

  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader eyebrow={teb("project")} title={t("choosePage.title")} />
      <ChoosePage agencyId={agencyId} choiceId={choiceId} pages={pages} from={from} />
    </div>
  );
}

function instagramHandle(v: unknown): string | null {
  const username = v && typeof v === "object" ? (v as { username?: unknown }).username : null;
  return typeof username === "string" ? username : null;
}
