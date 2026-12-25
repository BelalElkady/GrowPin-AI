import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { AgencySettingsForm } from "@/components/settings/agency-settings-form";
import { PersonalSettingsForm } from "@/components/settings/personal-settings-form";
import { isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { timeZoneOptions } from "@/lib/agency/time-zones";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";

const COUNTRIES = ["EG", "SA", "AE", "KW", "QA", "BH", "OM", "JO", "US", "GB"];

export default async function SettingsPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const { user, supabase } = await requireUser(
    locale,
    `/app/${agencyId}/settings`,
  );
  // The layout renders the no-access panel, but pages must not rely on it.
  const membership = await getMembership(agencyId);
  if (!membership) return null;

  const [t, profile] = await Promise.all([
    getTranslations("settings"),
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle(),
  ]);
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const countries = COUNTRIES.map((code) => ({
    code,
    label: names.of(code) ?? code,
  }));
  // A stored country outside the shortlist still shows up.
  const current = membership.agency.country;
  if (current && !COUNTRIES.includes(current))
    countries.push({ code: current, label: names.of(current) ?? current });
  // Listed on the server, so the browser's own zone list cannot disagree with the page.
  const zones = timeZoneOptions();
  const zone = membership.agency.timeZone;
  if (zone && !zones.includes(zone)) zones.push(zone);

  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader eyebrow={teb("settings")} title={t("title")} />
      <section className="panel flex flex-col gap-4">
        <h2 className="panel-title">{t("agencySection")}</h2>
        <AgencySettingsForm
          // Keyed by id, not by the saved values: a save revalidates this page,
          // and remounting on the new name would drop the "Saved" status.
          key={membership.agency.id}
          agencyId={membership.agency.id}
          initialName={membership.agency.name}
          initialCountry={current}
          countries={countries}
          initialTimeZone={zone}
          timeZones={zones}
          canEdit={isManager(membership.role)}
        />
      </section>
      <section className="panel flex flex-col gap-4">
        <h2 className="panel-title">{t("personalSection")}</h2>
        <PersonalSettingsForm initialFullName={profile.data?.full_name ?? ""} />
      </section>
    </div>
  );
}
