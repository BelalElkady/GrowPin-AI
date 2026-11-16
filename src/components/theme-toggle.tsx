"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { updatePreferencesAction } from "@/lib/prefs/actions";

export function ThemeToggle({ persist = false }: { persist?: boolean }) {
  const t = useTranslations("common");
  const { resolvedTheme, setTheme } = useTheme();

  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      data-testid="theme-toggle"
      aria-label={t("theme")}
      onClick={() => {
        const next = resolvedTheme === "light" ? "dark" : "light";
        setTheme(next);
        // Fire and forget: the UI must not wait, and failures are ignored.
        if (persist)
          void updatePreferencesAction({ theme: next }).catch(() => {});
      }}
    >
      {/* Icon swap is CSS-only so server and client markup match. */}
      <SunIcon className="hidden dark:block" />
      <MoonIcon className="dark:hidden" />
    </Button>
  );
}
