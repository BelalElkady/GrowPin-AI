import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ReportsTable } from "@/components/runs/reports-table";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { PAGE_SIZE } from "@/lib/runs/filters";
import { listDeliverableTypes, listReports } from "@/lib/runs/queries";

// The finished deliverables of the agency: one line per report, straight to the report.
export default async function DeliverablesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/deliverables`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const raw = (await searchParams).page;
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  const page = Number.isInteger(n) && n >= 1 && n < 100_000 ? n : 1;
  const [t, { rows, total }, types] = await Promise.all([
    getTranslations("deliverables"),
    listReports(agencyId, page),
    listDeliverableTypes(false),
  ]);
  const typeNames = Object.fromEntries(types.map((d) => [d.key, { en: d.nameEn, ar: d.nameAr }]));
  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader eyebrow={teb("deliverables")} title={t("title")} description={t("intro")} />
      <ReportsTable agencyId={agencyId} rows={rows} page={page} pages={Math.max(1, Math.ceil(total / PAGE_SIZE))} typeNames={typeNames} />
    </div>
  );
}
