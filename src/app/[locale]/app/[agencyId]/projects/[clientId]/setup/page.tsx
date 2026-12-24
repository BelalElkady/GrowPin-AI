import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { BrandForm } from "@/components/brand/brand-form";
import { ClientSystems } from "@/components/clients/client-systems";
import { ConnectedAccounts } from "@/components/clients/connected-accounts";
import { Panel } from "@/components/clients/panel";
import { DataFilesPanel } from "@/components/knowledge/data-files-panel";
import { DocumentsPanel } from "@/components/knowledge/documents-panel";
import { WebsitePanel } from "@/components/knowledge/website-panel";
import { SetupBasics } from "@/components/projects/setup/setup-basics";
import { SetupFields } from "@/components/projects/setup/setup-fields";
import { SetupContinue } from "@/components/projects/setup/setup-nav";
import { SetupReview } from "@/components/projects/setup/setup-review";
import { SetupShell } from "@/components/projects/setup/setup-shell";
import { TeamPicker } from "@/components/projects/team-picker";
import { canWrite } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { defaultBrandKit, getProjectBrandKit } from "@/lib/brand/queries";
import { listClientAccounts } from "@/lib/clients/accounts";
import { getClient } from "@/lib/clients/queries";
import { getClientKnowledge } from "@/lib/knowledge/queries";
import { metaAccess, readMetaEnv } from "@/lib/meta/env";
import { missingRequired, openStep, setupHref } from "@/lib/projects/setup";
import { listActiveSpecialists, listDeliverableTypes } from "@/lib/runs/queries";
import { listClientSystems } from "@/lib/systems/queries";
import { getWebsiteFill } from "@/lib/website/fill";

// A website read can take up to about 30 s; the platform default would cut the action short.
export const maxDuration = 60;

// The guided setup of a new project, one step at a time.
export default async function ProjectSetupPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string; clientId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale, agencyId, clientId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, setupHref(agencyId, clientId));
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, project] = await Promise.all([getTranslations(), getClient(clientId)]);
  if (!project || project.agencyId !== agencyId)
    return (
      <Panel
        testId="client-not-found"
        title={t("clients.notFoundTitle")}
        body={t("clients.notFoundBody")}
        backHref={`/app/${agencyId}/projects`}
        backLabel={t("clients.backToList")}
      />
    );
  // A finished project has its own page, and so does the note for someone who may only read.
  if (project.setupDone || !canWrite(membership.role) || membership.support) redirect(`/${locale}/app/${agencyId}/projects/${clientId}`);

  const step = openStep((await searchParams).step, project.setupStep);
  const [knowledge, fill, accounts, systems, types, active, brand] = await Promise.all([
    getClientKnowledge(clientId),
    step === "business" ? getWebsiteFill(clientId, project.website) : undefined,
    step === "accounts" ? listClientAccounts(clientId) : [],
    step === "accounts" ? listClientSystems(clientId) : [],
    step === "team" ? listDeliverableTypes() : [],
    step === "team" ? listActiveSpecialists() : [],
    step === "brand" || step === "review" ? getProjectBrandKit(agencyId, clientId) : null,
  ]);
  const heading = "text-lg font-semibold";

  return (
    <SetupShell agencyId={agencyId} project={project} step={step} furthest={project.setupStep}>
      {step === "basics" && (
        <SetupBasics agencyId={agencyId} project={project} country={String(knowledge.facts.find((f) => f.field === "country")?.value ?? "")} />
      )}
      {(step === "business" || step === "goals") && (
        // Keyed by step: each one keeps its own unsaved answers.
        <SetupFields key={step} agencyId={agencyId} clientId={clientId} step={step} facts={knowledge.facts} fill={fill} />
      )}
      {step === "sources" && (
        <div className="flex flex-col gap-8">
          <section className="flex flex-col gap-3">
            <h3 className={heading}>{t("knowledge.website.title")}</h3>
            <WebsitePanel clientId={clientId} initialUrl={project.website} website={knowledge.website} canEdit />
          </section>
          <section className="flex flex-col gap-3">
            <h3 className={heading}>{t("knowledge.documents.title")}</h3>
            <DocumentsPanel agencyId={agencyId} clientId={clientId} documents={knowledge.documents} canEdit />
          </section>
          <section className="flex flex-col gap-3">
            <h3 className={heading}>{t("knowledge.dataFiles.title")}</h3>
            <DataFilesPanel agencyId={agencyId} clientId={clientId} files={knowledge.dataFiles} canEdit />
          </section>
          <SetupContinue agencyId={agencyId} clientId={clientId} step="sources" />
        </div>
      )}
      {step === "accounts" && (
        <>
          {/* First, and outside the form: connecting leaves the page, and answers typed before it would be lost. */}
          <section id="client-accounts" className="flex scroll-mt-6 flex-col gap-3">
            <h3 className={heading}>{t("accounts.title")}</h3>
            <ConnectedAccounts
              agencyId={agencyId}
              clientId={clientId}
              accounts={accounts}
              canEdit
              access={metaAccess(readMetaEnv(process.env), agencyId)}
              from="setup"
            />
          </section>
          <section id="client-systems" className="flex scroll-mt-6 flex-col gap-3">
            <h3 className={heading}>{t("systems.title")}</h3>
            <ClientSystems clientId={clientId} systems={systems} canEdit />
          </section>
          <SetupFields key={step} agencyId={agencyId} clientId={clientId} step={step} facts={knowledge.facts} />
        </>
      )}
      {step === "team" && (
        <TeamPicker agencyId={agencyId} clientId={clientId} initial={project.team} active={active} types={types} canEdit setup />
      )}
      {step === "brand" && (
        <BrandForm
          agencyId={agencyId}
          defaults={brand ?? defaultBrandKit(membership.agency.name)}
          project={{ clientId, hasKit: brand !== null, own: brand?.own ?? false, canReset: !!brand?.own && brand.agencyHasKit, setup: true }}
        />
      )}
      {step === "review" && (
        <SetupReview
          agencyId={agencyId}
          clientId={clientId}
          required={missingRequired(knowledge.facts)}
          later={knowledge.facts.filter((f) => f.source === "missing" && !missingRequired(knowledge.facts).includes(f.field)).map((f) => f.field)}
          hasWebsite={knowledge.website?.status === "ok"}
          hasFiles={knowledge.documents.length + knowledge.dataFiles.length > 0}
          team={project.team}
          brand={brand}
        />
      )}
    </SetupShell>
  );
}
