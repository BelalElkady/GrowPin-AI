import { getTranslations, setRequestLocale } from "next-intl/server";
import { AgentsTable } from "@/components/admin/agents-table";
import { listAgents } from "@/lib/admin/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function AdminHome({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const [t, agents] = await Promise.all([getTranslations("admin"), listAgents()]);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-3xl leading-tight font-bold">{t("agents.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("agents.intro")}</p>
      </div>
      <AgentsTable agents={agents} locale={locale} />
    </div>
  );
}
