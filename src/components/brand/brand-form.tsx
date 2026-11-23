"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { saveBrandKitAction } from "@/lib/brand/actions";
import { logoUrl } from "@/lib/brand/logo-url";
import type { ErrorCode } from "@/lib/errors";

export type BrandDefaults = {
  displayName: string;
  primaryColor: string;
  accentColor: string;
  contactLine: string;
  footerText: string;
  logoLight: string | null;
  logoDark: string | null;
};

function LogoField({ name, label, current }: { name: "Light" | "Dark"; label: string; current: string | null }) {
  const t = useTranslations("brandKit");
  const url = logoUrl(current);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`logo${name}`}>{label}</Label>
      {url && (
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" className={`h-10 w-auto max-w-40 rounded border object-contain p-1 ${name === "Dark" ? "bg-neutral-900" : "bg-white"}`} />
          <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" name={`removeLogo${name}`} value="1" data-testid={`logo-remove-${name.toLowerCase()}`} />
            {t("removeLogo")}
          </label>
        </div>
      )}
      <input id={`logo${name}`} name={`logo${name}`} type="file" accept="image/png,image/jpeg,image/webp" data-testid={`logo-input-${name.toLowerCase()}`} className="text-sm" />
    </div>
  );
}

export function BrandForm({ agencyId, defaults }: { agencyId: string; defaults: BrandDefaults }) {
  const t = useTranslations("brandKit");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [error, setError] = useState<ErrorCode | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="flex max-w-xl flex-col gap-4"
      data-testid="brand-form"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setError(null);
        setSaved(false);
        startTransition(async () => {
          const res = await saveBrandKitAction(locale, agencyId, form);
          if (!res.ok) setError(res.error);
          else setSaved(true);
        });
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="displayName">{t("name")}</Label>
        <Input id="displayName" name="displayName" required maxLength={100} defaultValue={defaults.displayName} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="primaryColor">{t("primary")}</Label>
          <input id="primaryColor" name="primaryColor" type="color" defaultValue={defaults.primaryColor} className="h-9 w-full rounded border" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="accentColor">{t("accent")}</Label>
          <input id="accentColor" name="accentColor" type="color" defaultValue={defaults.accentColor} className="h-9 w-full rounded border" />
        </div>
      </div>
      <LogoField name="Light" label={t("logoLight")} current={defaults.logoLight} />
      <LogoField name="Dark" label={t("logoDark")} current={defaults.logoDark} />
      <p className="text-xs text-muted-foreground">{t("logoHelp")}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="contactLine">{t("contact")}</Label>
        <Input id="contactLine" name="contactLine" maxLength={200} defaultValue={defaults.contactLine} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="footerText">{t("footer")}</Label>
        <Input id="footerText" name="footerText" maxLength={300} defaultValue={defaults.footerText} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="brand-error">
          {te(error)}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-emerald-600" data-testid="brand-saved">
          {t("saved")}
        </p>
      )}
      <Button type="submit" disabled={pending} data-testid="brand-save" className="self-start">
        {t("save")}
      </Button>
    </form>
  );
}
