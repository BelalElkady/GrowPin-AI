"use client";

import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { usePathname, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { updatePreferencesAction } from "@/lib/prefs/actions";

export function LocaleSwitch({ persist = false }: { persist?: boolean }) {
  const t = useTranslations("common");
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const router = useRouter();
  const next: Locale = locale === "ar" ? "en" : "ar";

  return (
    <Button
      type="button"
      variant="outline"
      data-testid="locale-switch"
      aria-label={t("language")}
      lang={next}
      onClick={() => {
        // Fire and forget: the UI must not wait, and failures are ignored.
        if (persist)
          void updatePreferencesAction({ locale: next }).catch(() => {});
        router.replace(pathname, { locale: next });
      }}
    >
      {next === "ar" ? t("arabic") : t("english")}
    </Button>
  );
}
