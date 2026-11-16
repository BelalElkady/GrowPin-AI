import { getTranslations, setRequestLocale } from "next-intl/server";
import { ClientTable } from "@/components/clients/client-table";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { canWrite } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { listClients } from "@/lib/clients/queries";

export default async function ClientsPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/clients`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, clients] = await Promise.all([
    getTranslations("clients"),
    listClients(agencyId),
  ]);
  const writer = canWrite(membership.role);

  return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        {writer && (
          <Button asChild data-testid="new-client">
            <Link href={`/app/${agencyId}/clients/new`}>{t("new")}</Link>
          </Button>
        )}
      </div>
      {clients.length === 0 ? (
        <div
          data-testid="clients-empty"
          className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-10 text-center"
        >
          <p className="font-medium">{t("emptyTitle")}</p>
          <p className="text-sm text-muted-foreground">
            {writer ? t("emptyBody") : t("emptyRestricted")}
          </p>
        </div>
      ) : (
        <ClientTable agencyId={agencyId} clients={clients} />
      )}
    </div>
  );
}
