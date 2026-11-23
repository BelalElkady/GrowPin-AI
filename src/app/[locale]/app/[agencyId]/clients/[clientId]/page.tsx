import { getTranslations, setRequestLocale } from "next-intl/server";
import { AssignMembersDialog } from "@/components/clients/assign-members-dialog";
import { ClientForm } from "@/components/clients/client-form";
import { MemberAvatars } from "@/components/clients/member-avatars";
import { DataFilesPanel } from "@/components/knowledge/data-files-panel";
import { DocumentsPanel } from "@/components/knowledge/documents-panel";
import { GapsCard } from "@/components/knowledge/gaps-card";
import { ProfileForm } from "@/components/knowledge/profile-form";
import { WebsitePanel } from "@/components/knowledge/website-panel";
import { Panel } from "@/components/clients/panel";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { StartRunDialog } from "@/components/runs/start-run-dialog";
import { SupportPanel } from "@/components/support/support-panel";
import { Link } from "@/i18n/navigation";
import { WebsiteLink } from "@/components/clients/website-link";
import { canWrite, isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { getClient } from "@/lib/clients/queries";
import { computeGaps } from "@/lib/knowledge/gaps";
import { getClientKnowledge } from "@/lib/knowledge/queries";
import { listClientRuns, listDeliverableTypes } from "@/lib/runs/queries";
import { listSupportGrants } from "@/lib/support/queries";

// A website read can take up to about 30 s; the platform default would cut the action short.
export const maxDuration = 60;

export default async function ClientPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string; clientId: string }>;
}) {
  const { locale: rawLocale, agencyId, clientId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const { supabase } = await requireUser(
    locale,
    `/app/${agencyId}/clients/${clientId}`,
  );
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, tk, tr, client, knowledge, runs, types] = await Promise.all([
    getTranslations("clients"),
    getTranslations("knowledge"),
    getTranslations("runs"),
    getClient(clientId),
    getClientKnowledge(clientId),
    listClientRuns(clientId),
    listDeliverableTypes(),
  ]);
  const typeName = (key: string) => {
    const d = types.find((x) => x.key === key);
    return d ? (locale === "ar" ? d.nameAr : d.nameEn) : key;
  };

  // A client of another agency is treated as not found.
  if (!client || client.agencyId !== agencyId)
    return (
      <Panel
        testId="client-not-found"
        title={t("notFoundTitle")}
        body={t("notFoundBody")}
        backHref={`/app/${agencyId}/clients`}
        backLabel={t("backToList")}
      />
    );

  const manager = isManager(membership.role);
  const supportGrants = membership.role === "owner" ? await listSupportGrants(clientId) : null;
  let team: { userId: string; fullName: string; email: string }[] = [];
  if (manager) {
    const { data } = await supabase.rpc("agency_team", { _agency: agencyId });
    team = (data ?? []).map((m) => ({
      userId: m.user_id,
      fullName: m.full_name,
      email: m.email,
    }));
  }

  return (
    <div className="flex flex-col gap-8 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold" data-testid="client-name">
            {client.name}
          </h1>
          <div className="text-sm" data-testid="client-website">
            <WebsiteLink website={client.website} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
        {canWrite(membership.role) && types.length > 0 && (
          <StartRunDialog agencyId={agencyId} clientId={client.id} types={types} />
        )}
        {manager && (
          <AssignMembersDialog
            clientId={client.id}
            members={team}
            assigned={client.members.map((m) => m.userId)}
          />
        )}
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{tr("client.title")}</h2>
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tr("client.empty")}</p>
        ) : (
          <ul className="flex flex-col gap-2" data-testid="client-runs">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                <Link
                  href={`/app/${agencyId}/runs/${r.id}`}
                  data-testid={`run-link-${r.id}`}
                  className="text-sm font-medium underline-offset-4 hover:underline"
                >
                  {typeName(r.typeKey)}
                </Link>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <RunStatusBadge status={r.status} />
                  {new Date(r.createdAt).toISOString().slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t("members")}</h2>
        {client.members.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noMembers")}</p>
        ) : (
          <div className="flex flex-col gap-3">
            <MemberAvatars members={client.members} />
            <ul className="text-sm" data-testid="client-members">
              {client.members.map((m) => (
                <li key={m.userId}>{m.fullName}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {canWrite(membership.role) && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{t("editTitle")}</h2>
          <ClientForm
            mode="edit"
            clientId={client.id}
            initial={{ name: client.name, website: client.website }}
          />
        </section>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{tk("gaps.section")}</h2>
        <GapsCard gaps={computeGaps(knowledge.facts)} />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{tk("profile.title")}</h2>
        <ProfileForm
          clientId={client.id}
          facts={knowledge.facts}
          canEdit={canWrite(membership.role)}
          documents={knowledge.documents}
          dataFiles={knowledge.dataFiles}
          snapshots={knowledge.snapshots}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{tk("website.title")}</h2>
        <WebsitePanel
          clientId={client.id}
          initialUrl={client.website}
          website={knowledge.website}
          canEdit={canWrite(membership.role)}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{tk("documents.title")}</h2>
        <DocumentsPanel
          agencyId={agencyId}
          clientId={client.id}
          documents={knowledge.documents}
          canEdit={canWrite(membership.role)}
        />
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{tk("dataFiles.title")}</h2>
        <DataFilesPanel
          agencyId={agencyId}
          clientId={client.id}
          files={knowledge.dataFiles}
          canEdit={canWrite(membership.role)}
        />
      </section>
      {supportGrants && <SupportPanel clientId={client.id} grants={supportGrants} />}
    </div>
  );
}
