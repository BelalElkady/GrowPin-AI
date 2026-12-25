import { getTranslations, setRequestLocale } from "next-intl/server";
import { ThemeSync } from "@/components/theme-sync";
import { AppShell } from "@/components/app-shell/sidebar";
import { SupportBanner } from "@/components/support/support-banner";
import { Link } from "@/i18n/navigation";
import { isPlatformAdmin } from "@/lib/admin/queries";
import { getMembership, getMyAgencies } from "@/lib/agency/queries";
import { listMyNotifications } from "@/lib/notifications/queries";
import { listActiveRuns, listDeliverableTypes } from "@/lib/runs/queries";
import { LiveRuns } from "@/components/runs/live-runs";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";

// The bell and the running-work card are extras: when one cannot be read, the page itself still opens.
const extra = <T,>(fallback: T) => (error: unknown): T => {
  console.error(error);
  return fallback;
};

export default async function AgencyLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const { user, supabase } = await requireUser(locale, `/app/${agencyId}`);
  const membership = await getMembership(agencyId);

  if (!membership) {
    const t = await getTranslations("noAccess");
    return (
      <main
        data-testid="no-access"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center"
      >
        <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">{t("title")}</h1>
        <p className="max-w-md text-sm text-muted-foreground">{t("body")}</p>
        <Link
          href="/app"
          className="font-medium text-foreground underline dark:text-primary underline-offset-4"
        >
          {t("back")}
        </Link>
      </main>
    );
  }

  // Remember the agency for the next visit. Failures are ignored so this
  // never blocks rendering.
  try {
    if (!membership.support)
    await supabase
      .from("user_preferences")
      .update({ last_agency_id: membership.agency.id })
      .eq("user_id", user.id);
  } catch {
    // ignore
  }

  const [agencies, profile, prefs, admin, notes, types, activeRuns] = await Promise.all([
    getMyAgencies(),
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("user_preferences")
      .select("theme")
      .eq("user_id", user.id)
      .maybeSingle(),
    isPlatformAdmin(),
    listMyNotifications().catch(extra({ unread: 0, items: [] })),
    listDeliverableTypes(false).catch(extra([])),
    listActiveRuns(membership.agency.id).catch(extra([])),
  ]);
  const theme = prefs.data?.theme === "light" ? "light" : "dark";

  return (
    <AppShell
      agencyId={membership.agency.id}
      agencies={agencies.map(({ id, name }) => ({ id, name }))}
      canCreateAgency={!agencies.some((a) => a.role === "owner")}
      userName={profile.data?.full_name ?? ""}
      userEmail={user.email ?? ""}
      isPlatformAdmin={admin}
      notifications={{
        unread: notes.unread,
        items: notes.items,
        typeNames: Object.fromEntries(types.map((d) => [d.key, { en: d.nameEn, ar: d.nameAr }])),
      }}
    >
      <ThemeSync preferred={theme} />
      {membership.support && <SupportBanner support={membership.support} agencyName={membership.agency.name} />}
      {children}
      <LiveRuns
        agencyId={membership.agency.id}
        initial={activeRuns}
        typeNames={Object.fromEntries(types.map((d) => [d.key, { en: d.nameEn, ar: d.nameAr }]))}
      />
    </AppShell>
  );
}
