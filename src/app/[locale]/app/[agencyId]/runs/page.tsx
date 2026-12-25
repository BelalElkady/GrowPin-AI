import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { RunsFilters } from "@/components/runs/runs-filters";
import { RunsSummary } from "@/components/runs/runs-summary";
import { RunsTable } from "@/components/runs/runs-table";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { parseRunFilters } from "@/lib/runs/filters";
import { countRunsByStatus, listAgencyClients, listDeliverableTypes, listRuns } from "@/lib/runs/queries";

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
  const [t, { rows, total }, clients, types, counts] = await Promise.all([
    getTranslations("runs.list"),
    listRuns(agencyId, filters),
    listAgencyClients(agencyId),
    listDeliverableTypes(false),
    countRunsByStatus(agencyId),
  ]);
  const typeNames = Object.fromEntries(types.map((d) => [d.key, { en: d.nameEn, ar: d.nameAr }]));
  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader eyebrow={teb("runs")} title={t("title")} description={t("intro")} />
      <RunsSummary agencyId={agencyId} counts={counts} filters={filters} />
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
