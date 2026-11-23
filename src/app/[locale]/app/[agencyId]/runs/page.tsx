import { getTranslations, setRequestLocale } from "next-intl/server";
import { RunsFilters } from "@/components/runs/runs-filters";
import { RunsTable } from "@/components/runs/runs-table";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { parseRunFilters } from "@/lib/runs/filters";
import { listAgencyClients, listDeliverableTypes, listRuns } from "@/lib/runs/queries";

export default async function RunsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/runs`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const filters = parseRunFilters(await searchParams);
  const [t, { rows, total }, clients, types] = await Promise.all([
    getTranslations("runs.list"),
    listRuns(agencyId, filters),
    listAgencyClients(agencyId),
    listDeliverableTypes(false),
  ]);
  const typeNames = Object.fromEntries(types.map((d) => [d.key, { en: d.nameEn, ar: d.nameAr }]));
  return (
    <div className="flex flex-col gap-6 p-6">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      <RunsFilters
        agencyId={agencyId}
        filters={filters}
        clients={clients}
        types={types.map((d) => ({ key: d.key, name: locale === "ar" ? d.nameAr : d.nameEn }))}
      />
      <RunsTable agencyId={agencyId} rows={rows} total={total} filters={filters} typeNames={typeNames} />
    </div>
  );
}
