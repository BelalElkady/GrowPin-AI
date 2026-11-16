"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePathname, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import {
  updatePreferencesAction,
  updateProfileAction,
} from "@/lib/prefs/actions";

export function PersonalSettingsForm({
  initialFullName,
}: {
  initialFullName: string;
}) {
  const t = useTranslations("settings");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [fullName, setFullName] = useState(initialFullName);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setProfileSaved(false);
    startTransition(async () => {
      const res = await updateProfileAction({ fullName });
      if (res.ok) setProfileSaved(true);
      else setError(res.error);
    });
  }

  async function savePrefs(input: {
    locale?: Locale;
    theme?: "dark" | "light";
  }) {
    setError(null);
    setPrefsSaved(false);
    const res = await updatePreferencesAction(input);
    if (res.ok) setPrefsSaved(true);
    else setError(res.error);
    return res.ok;
  }

  async function onLocale(next: string) {
    if ((next !== "en" && next !== "ar") || next === locale) return;
    await savePrefs({ locale: next });
    router.replace(pathname, { locale: next });
  }

  function onTheme(next: string) {
    if (next !== "dark" && next !== "light") return;
    setTheme(next);
    void savePrefs({ theme: next });
  }

  return (
    <div className="flex max-w-md flex-col gap-4">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="settingsFullName">{t("fullName")}</Label>
          <Input
            id="settingsFullName"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            required
            maxLength={120}
            autoComplete="name"
          />
        </div>
        {profileSaved && (
          <p
            role="status"
            data-testid="profile-saved"
            className="text-sm text-muted-foreground"
          >
            {t("saved")}
          </p>
        )}
        <Button
          type="submit"
          disabled={pending}
          data-testid="profile-save"
          className="self-start"
        >
          {t("saveProfile")}
        </Button>
      </form>
      <div className="flex flex-col gap-2">
        <Label htmlFor="prefLanguage">{tc("language")}</Label>
        <Select value={locale} onValueChange={onLocale}>
          <SelectTrigger
            id="prefLanguage"
            data-testid="pref-language"
            className="w-full"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="en" data-testid="pref-language-en">
              {tc("english")}
            </SelectItem>
            <SelectItem value="ar" data-testid="pref-language-ar">
              {tc("arabic")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="prefTheme">{tc("theme")}</Label>
        <Select
          value={resolvedTheme === "light" ? "light" : "dark"}
          onValueChange={onTheme}
        >
          <SelectTrigger
            id="prefTheme"
            data-testid="pref-theme"
            className="w-full"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="dark" data-testid="pref-theme-dark">
              {tc("themeDark")}
            </SelectItem>
            <SelectItem value="light" data-testid="pref-theme-light">
              {tc("themeLight")}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      {error && (
        <p
          role="alert"
          data-testid="settings-error"
          className="text-sm text-destructive"
        >
          {te(error)}
        </p>
      )}
      {prefsSaved && (
        <p
          role="status"
          data-testid="prefs-saved"
          className="text-sm text-muted-foreground"
        >
          {t("saved")}
        </p>
      )}
    </div>
  );
}
