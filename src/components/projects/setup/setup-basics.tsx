"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { SetupNav } from "@/components/projects/setup/setup-nav";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { clientInputSchema } from "@/lib/clients/schema";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";
import { COUNTRY_CODES } from "@/lib/knowledge/values";
import { createProjectAction, saveSetupStepAction } from "@/lib/projects/actions";
import { setupHref } from "@/lib/projects/setup";

// The first step. Without a project it creates one; coming back to it later edits the same answers.
export function SetupBasics({
  agencyId,
  project,
  country: savedCountry,
}: {
  agencyId: string;
  project: { id: string; name: string; website: string | null } | null;
  country: string;
}) {
  const t = useTranslations("clients");
  const ts = useTranslations("projects.setup");
  const tk = useTranslations("knowledge");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [name, setName] = useState(project?.name ?? "");
  const [website, setWebsite] = useState(project?.website ?? "");
  const [country, setCountry] = useState(savedCountry);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const names = new Intl.DisplayNames([locale], { type: "region" });

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const typed = website.trim();
    const input = { name, website: typed && !/^[a-z][a-z0-9+.-]*:/i.test(typed) ? `https://${typed}` : typed };
    if (!clientInputSchema.safeParse(input).success || !country) {
      setError("invalid_input");
      return;
    }
    startTransition(async () => {
      if (!project) {
        // Creating redirects to the next step and never returns.
        const res = await createProjectAction(locale, agencyId, { ...input, country });
        if (res && !res.ok) setError(res.error);
        return;
      }
      const res = await saveSetupStepAction(locale, project.id, "basics", {
        details: input.name === project.name && input.website === (project.website ?? "") ? null : input,
        facts: country === savedCountry ? [] : [{ field: "country", value: country, source: "client_provided", sourceRef: null }],
      });
      if (!res.ok) setError(res.error);
      else if (Object.keys(res.data.errors).length > 0) setError(Object.values(res.data.errors)[0]);
      else router.push(setupHref(agencyId, project.id, "business"));
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-8" data-testid="client-form" noValidate>
      <div className="flex max-w-lg flex-col gap-5">
        <div className="flex flex-col gap-2">
          <Label htmlFor="clientName">{t("name")}</Label>
          <Input id="clientName" dir={textDirection(name)} value={name} onChange={(e) => setName(e.target.value)} required maxLength={160} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="projectCountry">{tk("fields.country.label")}</Label>
          <select
            id="projectCountry"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            required
            className="h-9 w-full rounded-xl border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          >
            <option value="" />
            {COUNTRY_CODES.map((c) => (
              <option key={c} value={c}>
                {names.of(c) ?? c}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="clientWebsite">{t("website")}</Label>
          <Input
            id="clientWebsite"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            dir="ltr"
            placeholder="https://"
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">{t("websiteHint")}</p>
        </div>
        {error && (
          <p role="alert" data-testid="client-error" className="text-sm text-destructive">
            {te(error)}
          </p>
        )}
      </div>
      <SetupNav label={ts("next")} pending={pending} />
    </form>
  );
}
