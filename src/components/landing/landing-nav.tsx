import { getTranslations } from "next-intl/server";
import { LocaleSwitch } from "@/components/locale-switch";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

// The top bar of the public page: sticky, a few anchors, language and theme, and the two actions.
export async function LandingNav({ signedIn }: { signedIn: boolean }) {
  const t = await getTranslations();
  const links = [
    ["#how", t("landing.nav.how")],
    ["#hubs", t("landing.nav.hubs")],
    ["#team", t("landing.nav.team")],
    ["#evidence", t("landing.nav.evidence")],
    ["#brand", t("landing.nav.brand")],
  ] as const;
  return (
    <header className="sticky top-0 z-30 border-b bg-background/90 backdrop-blur" data-testid="landing-nav">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2 text-xl font-extrabold">
            <span aria-hidden className="size-3 rounded-sm bg-primary" />
            {t("common.appName")}
          </Link>
          <nav aria-label={t("landing.nav.label")} className="hidden items-center gap-6 text-sm md:flex">
            {links.map(([href, label]) => (
              <a key={href} href={href} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                {label}
              </a>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <LocaleSwitch />
          <ThemeToggle />
          {signedIn ? (
            <Button asChild>
              <Link href="/app" data-testid="landing-open-app">{t("landing.nav.openApp")}</Link>
            </Button>
          ) : (
            <>
              <Button variant="ghost" asChild className="hidden sm:inline-flex">
                <Link href="/sign-in" data-testid="landing-sign-in">{t("landing.nav.signIn")}</Link>
              </Button>
              <Button asChild>
                <Link href="/sign-up" data-testid="landing-start">{t("landing.nav.start")}</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
