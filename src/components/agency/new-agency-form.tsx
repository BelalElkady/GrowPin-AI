"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { CountrySelect, NO_COUNTRY } from "@/components/agency/country-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { createAgencyAction } from "@/lib/agency/actions";
import type { ErrorCode } from "@/lib/errors";

export function NewAgencyForm({
  countries,
}: {
  countries: { code: string; label: string }[];
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [name, setName] = useState("");
  const [country, setCountry] = useState(NO_COUNTRY);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createAgencyAction(locale, {
        name,
        country: country === NO_COUNTRY ? undefined : country,
      });
      // On success the action redirects and never returns.
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label htmlFor="agencyName">{t("onboarding.name")}</Label>
        <Input
          id="agencyName"
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          minLength={2}
          maxLength={120}
          autoComplete="organization"
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="agencyCountry">{t("onboarding.country")}</Label>
        <CountrySelect
          id="agencyCountry"
          countries={countries}
          value={country}
          onChange={setCountry}
        />
      </div>
      {error && (
        <p
          role="alert"
          data-testid="form-error"
          className="text-sm text-destructive"
        >
          {t(`errors.${error}`)}
        </p>
      )}
      <Button
        type="submit"
        disabled={pending}
        data-testid="create-agency-submit"
      >
        {t("onboarding.submit")}
      </Button>
    </form>
  );
}
