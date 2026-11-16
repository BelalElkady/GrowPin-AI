import { getTranslations, setRequestLocale } from "next-intl/server";
import { LocaleSwitch } from "@/components/locale-switch";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export default async function HomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex items-center justify-between gap-4 border-b px-6 py-4">
        <span className="text-xl font-bold tracking-tight">
          {t("common.appName")}
        </span>
        <div className="flex items-center gap-2">
          <LocaleSwitch />
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-6 px-6 text-center">
        <h1 className="max-w-2xl text-4xl font-bold leading-tight sm:text-5xl">
          {t("home.tagline")}
        </h1>
        <p className="max-w-xl text-lg text-muted-foreground">
          {t("home.subtitle")}
        </p>
        <div className="flex items-center gap-3">
          <Button size="lg" asChild>
            <Link href="/sign-up">{t("auth.signUp")}</Link>
          </Button>
          <Button size="lg" variant="outline" asChild>
            <Link href="/sign-in">{t("auth.signIn")}</Link>
          </Button>
        </div>
      </main>
    </div>
  );
}
