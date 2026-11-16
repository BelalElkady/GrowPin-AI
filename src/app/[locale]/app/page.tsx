import { getTranslations, setRequestLocale } from "next-intl/server";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import { signOut } from "@/lib/auth/actions";
import { requireUser } from "@/lib/auth/require-user";

// Placeholder: replaced by the real app shell in Task 7.
export default async function AppPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireUser(locale as Locale, "/app");
  const t = await getTranslations();
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4">
      <p>{t("auth.appPlaceholder")}</p>
      <form action={signOut.bind(null, locale as Locale)}>
        <Button type="submit" variant="outline" data-testid="sign-out">
          {t("auth.signOut")}
        </Button>
      </form>
    </main>
  );
}
