import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AgentSettingsForm } from "@/components/admin/agent-settings-form";
import { PromptEditor } from "@/components/admin/prompt-editor";
import { TestPanel } from "@/components/admin/test-panel";
import { VersionHistory } from "@/components/admin/version-history";
import { Link } from "@/i18n/navigation";
import { getAgentDetail } from "@/lib/admin/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";

// A model test can take up to about a minute.
export const maxDuration = 60;

export default async function AgentPage({
  params,
}: {
  params: Promise<{ locale: string; key: string }>;
}) {
  const { locale: rawLocale, key } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const [t, detail] = await Promise.all([getTranslations("admin"), getAgentDetail(key)]);
  if (!detail) notFound();
  const { agent, versions } = detail;
  const active = versions.find((v) => v.version === agent.active_version);
  return (
    <div className="flex flex-col gap-8">
      <div>
        <Link
          href="/admin"
          className="text-sm text-muted-foreground underline underline-offset-4"
        >
          {t("agents.back")}
        </Link>
        <h1 data-testid="agent-title" className="mt-2 text-3xl leading-tight font-bold">
          {locale === "ar" ? agent.name_ar : agent.name_en}
        </h1>
        <p className="text-sm text-muted-foreground">
          {locale === "ar" ? agent.description_ar : agent.description_en}
        </p>
      </div>
      <AgentSettingsForm
        agentKey={agent.key}
        isSpecialist={agent.kind === "specialist"}
        initial={{
          model: agent.model,
          maxTokens: agent.max_tokens,
          temperature: Number(agent.temperature),
          active: agent.active,
        }}
      />
      <PromptEditor
        key={agent.active_version ?? 0}
        agentKey={agent.key}
        initialBody={active?.body ?? ""}
      />
      <TestPanel
        agentKey={agent.key}
        versions={versions.map((v) => v.version)}
        activeVersion={agent.active_version}
      />
      <VersionHistory
        agentKey={agent.key}
        versions={versions}
        activeVersion={agent.active_version}
      />
    </div>
  );
}
