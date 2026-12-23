import { getTranslations, setRequestLocale } from "next-intl/server";
import { Panel } from "@/components/clients/panel";
import { RunDetail } from "@/components/runs/run-detail";
import { canWrite } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { getRunDetail } from "@/lib/runs/queries";

export default async function RunPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string; runId: string }>;
}) {
  const { locale: rawLocale, agencyId, runId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/runs/${runId}`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, run] = await Promise.all([getTranslations("runs.detail"), getRunDetail(runId)]);
  // RLS hides runs of clients the user cannot access; another agency's run is not found either.
  if (!run || run.agencyId !== agencyId)
    return (
      <Panel
        testId="run-not-found"
        title={t("notFoundTitle")}
        body={t("notFoundBody")}
        backHref={`/app/${agencyId}/projects`}
        backLabel={t("backToClients")}
      />
    );
  return <RunDetail run={run} agencyId={agencyId} canEdit={canWrite(membership.role)} />;
}
