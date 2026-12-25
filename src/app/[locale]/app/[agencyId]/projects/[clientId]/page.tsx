import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { BrandForm } from "@/components/brand/brand-form";
import { BrandPreview } from "@/components/brand/brand-preview";
import { AssignMembersDialog } from "@/components/clients/assign-members-dialog";
import { ClientEditor } from "@/components/clients/client-editor";
import { ClientSystems } from "@/components/clients/client-systems";
import { ConnectedAccounts } from "@/components/clients/connected-accounts";
import { ContactsPanel } from "@/components/clients/contacts-panel";
import { ClientSetup } from "@/components/clients/client-setup";
import { ClientTabs } from "@/components/clients/client-tabs";
import { MemberAvatars } from "@/components/clients/member-avatars";
import { DataFilesPanel } from "@/components/knowledge/data-files-panel";
import { DocumentsPanel } from "@/components/knowledge/documents-panel";
import { GapsCard } from "@/components/knowledge/gaps-card";
import { ProfileView } from "@/components/knowledge/profile-form";
import { WebsitePanel } from "@/components/knowledge/website-panel";
import { Panel } from "@/components/clients/panel";
import { ProjectOffice } from "@/components/office/project-office";
import { ContentSection } from "@/components/posts/content-section";
import { ProjectActions } from "@/components/projects/project-actions";
import { TeamPicker } from "@/components/projects/team-picker";
import { StartRunDialog } from "@/components/runs/start-run-dialog";
import { SupportPanel } from "@/components/support/support-panel";
import { WebsiteLink } from "@/components/clients/website-link";
import { canWrite, isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { defaultBrandKit, getProjectBrandKit } from "@/lib/brand/queries";
import { listClientAccounts } from "@/lib/clients/accounts";
import { getClient } from "@/lib/clients/queries";
import { parseClientTab } from "@/lib/clients/tabs";
import { listContacts } from "@/lib/contacts/queries";
import { computeGaps } from "@/lib/knowledge/gaps";
import { getClientKnowledge } from "@/lib/knowledge/queries";
import { metaAccess, readMetaEnv } from "@/lib/meta/env";
import { setupHref } from "@/lib/projects/setup";
import { countClientRuns, getOfficeRun, listActiveSpecialists, listDeliverableTypes } from "@/lib/runs/queries";
import { listSupportGrants } from "@/lib/support/queries";
import { listClientSystems } from "@/lib/systems/queries";

// A website read can take up to about 30 s; the platform default would cut the action short.
export const maxDuration = 60;

export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string; clientId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale, agencyId, clientId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const sp = await searchParams;
  const tab = parseClientTab(sp.tab);
  const { supabase } = await requireUser(
    locale,
    `/app/${agencyId}/projects/${clientId}`,
  );
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, tk, ta, tt, client, knowledge, types, runCount, accounts, systems, ts, specialists, tb] = await Promise.all([
    getTranslations("clients"),
    getTranslations("knowledge"),
    getTranslations("accounts"),
    getTranslations("projects.team"),
    getClient(clientId),
    getClientKnowledge(clientId),
    listDeliverableTypes(),
    countClientRuns(clientId),
    listClientAccounts(clientId),
    listClientSystems(clientId),
    getTranslations("systems"),
    listActiveSpecialists(),
    getTranslations("brandKit"),
  ]);

  // A client of another agency is treated as not found.
  if (!client || client.agencyId !== agencyId)
    return (
      <Panel
        testId="client-not-found"
        title={t("notFoundTitle")}
        body={t("notFoundBody")}
        backHref={`/app/${agencyId}/projects`}
        backLabel={t("backToList")}
      />
    );

  const editor = canWrite(membership.role) && !membership.support;
  if (!client.setupDone) {
    if (editor) redirect(`/${locale}${setupHref(agencyId, clientId)}`);
    return (
      <Panel
        testId="setup-open"
        title={t("setupOpenTitle")}
        body={t("setupOpenBody")}
        backHref={`/app/${agencyId}/projects`}
        backLabel={t("backToList")}
      />
    );
  }

  const manager = isManager(membership.role);
  const contacts = tab === "contacts" ? await listContacts(client.id) : [];
  const brand = tab === "profile" ? await getProjectBrandKit(agencyId, client.id) : null;
  const officeRun = tab === "overview" ? await getOfficeRun(client.id) : null;
  const gaps = computeGaps(knowledge.facts);
  const hasSource =
    knowledge.website?.status === "ok" ||
    knowledge.documents.some((d) => d.status === "parsed") ||
    knowledge.dataFiles.some((f) => f.status === "parsed");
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

  const sources = {
    documents: knowledge.documents,
    dataFiles: knowledge.dataFiles,
    snapshots: knowledge.snapshots,
  };
  const gapsSection = (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{tk("gaps.section")}</h2>
      <GapsCard gaps={gaps} />
    </section>
  );

  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-8 px-6 py-8">
      <PageHeader
          eyebrow={teb("project")}
        titleTestId="client-name"
        title={client.name}
        description={
          <span data-testid="client-website">
            <WebsiteLink website={client.website} />
          </span>
        }
        actions={
          <>
            {canWrite(membership.role) && types.length > 0 && (
              <StartRunDialog
                agencyId={agencyId}
                clientId={client.id}
                types={types}
                facts={knowledge.facts}
                team={client.team}
                specialists={specialists}
                accounts={accounts}
                canConnect={editor}
                access={metaAccess(readMetaEnv(process.env), agencyId)}
              />
            )}
            {manager && (
              <AssignMembersDialog clientId={client.id} members={team} assigned={client.members.map((m) => m.userId)} />
            )}
            {editor && (
              <ProjectActions
                agencyId={agencyId}
                project={{ id: client.id, name: client.name, website: client.website, setupDone: true }}
                canDelete={manager}
                place="page"
              />
            )}
          </>
        }
      />

      <ClientTabs agencyId={agencyId} clientId={client.id} current={tab} />

      {tab === "overview" && (
        <>
          {canWrite(membership.role) && (
            <ClientSetup agencyId={agencyId} clientId={client.id} missingFacts={gaps.length} hasSource={hasSource} runCount={runCount} />
          )}

          <ProjectOffice agencyId={agencyId} team={client.team} run={officeRun} />

          <section className="panel flex flex-col gap-4">
            <h2 className="panel-title">{t("members")}</h2>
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
          <section id="project-team" className="flex scroll-mt-6 flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-lg font-semibold">{tt("title")}</h2>
              <p className="text-sm text-muted-foreground">{tt("intro")}</p>
            </div>
            <TeamPicker
              // What was saved is what it starts from again.
              key={client.team?.join() ?? "all"}
              agencyId={agencyId}
              clientId={client.id}
              initial={client.team}
              active={specialists}
              types={types}
              canEdit={editor}
            />
          </section>
          {supportGrants && <SupportPanel clientId={client.id} grants={supportGrants} />}
        </>
      )}

      {tab === "content" && <ContentSection membership={membership} searchParams={sp} clientId={client.id} />}

      {tab === "contacts" && (
        <ContactsPanel
          // Keyed by client: the review switch keeps its own state.
          key={client.id}
          clientId={client.id}
          contacts={contacts}
          // Support access is read-only (rule 7).
          canEdit={canWrite(membership.role) && !membership.support}
          canSetReview={manager}
          internalReview={client.internalReview}
        />
      )}

      {tab === "profile" && (
        <>
          {canWrite(membership.role) ? (
            // One form, one save button: the details and every profile field.
            <ClientEditor
              clientId={client.id}
              initial={{ name: client.name, website: client.website }}
              facts={knowledge.facts}
              sources={sources}
            >
              {gapsSection}
            </ClientEditor>
          ) : (
            <>
              {gapsSection}
              <section id="client-profile" className="flex scroll-mt-6 flex-col gap-3">
                <h2 className="text-lg font-semibold">{tk("profile.title")}</h2>
                <ProfileView facts={knowledge.facts} sources={sources} />
              </section>
            </>
          )}

          <section id="client-website" className="panel flex scroll-mt-6 flex-col gap-4">
            <h2 className="panel-title">{tk("website.title")}</h2>
            <WebsitePanel
              clientId={client.id}
              initialUrl={client.website}
              website={knowledge.website}
              canEdit={canWrite(membership.role)}
            />
          </section>

          <section id="client-accounts" className="panel flex scroll-mt-6 flex-col gap-4">
            <h2 className="panel-title">{ta("title")}</h2>
            <ConnectedAccounts
              agencyId={agencyId}
              clientId={client.id}
              accounts={accounts}
              // Support access is read-only: it never connects or disconnects (rule 7).
              canEdit={canWrite(membership.role) && !membership.support}
              access={metaAccess(readMetaEnv(process.env), agencyId)}
            />
          </section>

          <section id="client-systems" className="panel flex scroll-mt-6 flex-col gap-4">
            <h2 className="panel-title">{ts("title")}</h2>
            <ClientSystems clientId={client.id} systems={systems} canEdit={canWrite(membership.role) && !membership.support} />
          </section>

          {(editor || brand) && (
            <section id="client-brand" className="flex scroll-mt-6 flex-col gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold">{tb("title")}</h2>
                <p className="text-sm text-muted-foreground" data-testid="project-brand-source">
                  {tb(brand?.own ? "projectOwn" : brand ? "projectAgency" : "projectUnset")}
                </p>
              </div>
              {editor ? (
                <BrandForm
                  agencyId={agencyId}
                  defaults={brand ?? defaultBrandKit(membership.agency.name)}
                  project={{ clientId: client.id, hasKit: brand !== null, own: brand?.own ?? false, canReset: !!brand?.own && brand.agencyHasKit, setup: false }}
                />
              ) : (
                brand && <BrandPreview kit={brand} />
              )}
            </section>
          )}

          <section className="panel flex flex-col gap-4">
            <h2 className="panel-title">{tk("documents.title")}</h2>
            <DocumentsPanel
              agencyId={agencyId}
              clientId={client.id}
              documents={knowledge.documents}
              canEdit={canWrite(membership.role)}
            />
          </section>

          <section className="panel flex flex-col gap-4">
            <h2 className="panel-title">{tk("dataFiles.title")}</h2>
            <DataFilesPanel
              agencyId={agencyId}
              clientId={client.id}
              files={knowledge.dataFiles}
              canEdit={canWrite(membership.role)}
            />
          </section>
        </>
      )}
    </div>
  );
}
