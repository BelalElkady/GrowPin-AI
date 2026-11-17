import { getTranslations, setRequestLocale } from "next-intl/server";
import { LocaleSwitch } from "@/components/locale-switch";
import { AcceptInvite } from "@/components/team/accept-invite";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const ROLES = ["admin", "strategist", "viewer"] as const;
type PreviewStatus = "valid" | "expired" | "used" | "revoked";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale: rawLocale, token } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations();

  let agencyName = "";
  let role = "";
  let status: PreviewStatus | "unknown" = "unknown";
  let email: string | null = null;

  if (isUuid(token)) {
    const supabase = await createSupabaseServerClient();
    const [{ data: preview }, { data: auth }] = await Promise.all([
      supabase.rpc("invitation_preview", { _token: token }),
      supabase.auth.getUser(),
    ]);
    const row = Array.isArray(preview) ? preview[0] : preview;
    if (
      row &&
      ["valid", "expired", "used", "revoked"].includes(row.status)
    ) {
      status = row.status as PreviewStatus;
      agencyName = row.agency_name;
      role = row.role;
    }
    email = auth.user?.email ?? null;
  }

  const next = `/invite/${token}`;
  const nextQuery = `?next=${encodeURIComponent(`/${locale}${next}`)}`;
  const roleLabel = (ROLES as readonly string[]).includes(role)
    ? t(`team.roles.${role as (typeof ROLES)[number]}`)
    : role;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-end gap-2 px-6 py-4">
        <LocaleSwitch />
        <ThemeToggle />
      </header>
      <main className="flex flex-1 items-center justify-center px-6 pb-16">
        <div
          className="flex w-full max-w-sm flex-col gap-6"
          data-testid="invite-page"
        >
          {status === "valid" ? (
            <>
              <div className="flex flex-col gap-1">
                <h1 className="text-2xl font-bold" data-testid="invite-title">
                  {t.rich("invite.join", {
                    agency: agencyName,
                    role: roleLabel,
                    bdi: (chunks) => <bdi>{chunks}</bdi>,
                  })}
                </h1>
                <p className="text-sm text-muted-foreground">
                  {t("invite.description")}
                </p>
              </div>
              {email ? (
                <AcceptInvite token={token} email={email} />
              ) : (
                <div className="flex flex-col gap-3">
                  <p className="text-sm text-muted-foreground">
                    {t("invite.signInPrompt")}
                  </p>
                  <Button asChild data-testid="invite-sign-in">
                    <Link href={`/sign-in${nextQuery}`}>{t("auth.signIn")}</Link>
                  </Button>
                  <Button asChild variant="outline" data-testid="invite-sign-up">
                    <Link href={`/sign-up${nextQuery}`}>{t("auth.signUp")}</Link>
                  </Button>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col gap-1">
              <h1 className="text-2xl font-bold">{t("invite.title")}</h1>
              <p
                className="text-sm text-muted-foreground"
                data-testid="invite-status"
                data-status={status}
              >
                {t(`invite.status.${status}`)}
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
