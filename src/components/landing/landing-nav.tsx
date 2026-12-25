import { getTranslations } from "next-intl/server";
import { GrowPinLogo } from "@/components/brand/growpin-logo";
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
      <div className="mx-auto flex max-w-[80rem] items-center justify-between gap-4 px-5 py-3 md:px-8">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center">
            <GrowPinLogo nameClassName="hidden sm:block" />
          </Link>
          <nav aria-label={t("landing.nav.label")} className="hidden items-center gap-1 text-sm lg:flex">
            {links.map(([href, label]) => (
              <a key={href} href={href} className="rounded-full px-3 py-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                {label}
              </a>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <LocaleSwitch />
          <ThemeToggle />
          {signedIn ? (
            <Button className="rounded-full" asChild>
              <Link href="/app" data-testid="landing-open-app">{t("landing.nav.openApp")}</Link>
            </Button>
          ) : (
            <>
              <Button variant="ghost" asChild className="hidden sm:inline-flex">
                <Link href="/sign-in" data-testid="landing-sign-in">{t("landing.nav.signIn")}</Link>
              </Button>
              <Button className="rounded-full" asChild>
                <Link href="/sign-up" data-testid="landing-start">{t("landing.nav.start")}</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
