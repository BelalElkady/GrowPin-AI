"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { CountrySelect, NO_COUNTRY } from "@/components/agency/country-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { setAgencyTimeZoneAction } from "@/lib/agency/actions";
import type { ErrorCode } from "@/lib/errors";
import { updateAgencyAction } from "@/lib/prefs/actions";

export function AgencySettingsForm({
  agencyId,
  initialName,
  initialCountry,
  countries,
  initialTimeZone,
  timeZones,
  canEdit,
}: {
  agencyId: string;
  initialName: string;
  initialCountry: string | null;
  countries: { code: string; label: string }[];
  initialTimeZone: string | null;
  timeZones: string[];
  canEdit: boolean;
}) {
  const t = useTranslations("settings");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [name, setName] = useState(initialName);
  const [country, setCountry] = useState(initialCountry ?? NO_COUNTRY);
  // Empty means not set, which reads as UTC.
  const [timeZone, setTimeZone] = useState(initialTimeZone ?? "");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    startTransition(async () => {
      let res = await updateAgencyAction(locale, agencyId, {
        name,
        country: country === NO_COUNTRY ? undefined : country,
      });
      // Only a changed zone is sent, so the audit log records real changes.
      if (res.ok && timeZone !== (initialTimeZone ?? "")) res = await setAgencyTimeZoneAction(locale, agencyId, timeZone);
      if (res.ok) setSaved(true);
      else setError(res.error);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-md flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="settingsAgencyName">{t("agencyName")}</Label>
        <Input
          id="settingsAgencyName"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={!canEdit}
          required
          minLength={2}
          maxLength={120}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="settingsAgencyCountry">{t("country")}</Label>
        <CountrySelect
          id="settingsAgencyCountry"
          countries={countries}
          value={country}
          onChange={setCountry}
          disabled={!canEdit}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="settingsTimeZone">{t("timeZone")}</Label>
        <select
          id="settingsTimeZone"
          className="h-10 rounded-xl border border-input bg-popover px-3 text-sm disabled:cursor-not-allowed disabled:opacity-50"
          value={timeZone}
          onChange={(e) => setTimeZone(e.target.value)}
          disabled={!canEdit}
        >
          {!initialTimeZone && <option value="">{t("timeZoneUnset")}</option>}
          {timeZones.map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">{t("timeZoneHint")}</p>
      </div>
      {!canEdit && (
        <p className="text-sm text-muted-foreground">{t("managersOnly")}</p>
      )}
      {error && (
        <p
          role="alert"
          data-testid="agency-error"
          className="text-sm text-destructive"
        >
          {te(error)}
        </p>
      )}
      {saved && (
        <p
          role="status"
          data-testid="agency-saved"
          className="text-sm text-muted-foreground"
        >
          {t("saved")}
        </p>
      )}
      {canEdit && (
        <Button
          type="submit"
          disabled={pending}
          data-testid="agency-save"
          className="self-start"
        >
          {t("saveAgency")}
        </Button>
      )}
    </form>
  );
}
