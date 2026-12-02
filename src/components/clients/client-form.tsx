"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { createClientAction } from "@/lib/clients/actions";
import { clientInputSchema } from "@/lib/clients/schema";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";

// Adding a client. An existing client is edited in ClientEditor.
export function ClientForm({ agencyId }: { agencyId: string }) {
  const t = useTranslations("clients");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const input = { name, website };
    if (!clientInputSchema.safeParse(input).success) {
      setError("invalid_input");
      return;
    }
    startTransition(async () => {
      // Creating redirects to the client page and never returns.
      const res = await createClientAction(locale, agencyId, input);
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex max-w-lg flex-col gap-4" data-testid="client-form">
      <div className="flex flex-col gap-2">
        <Label htmlFor="clientName">{t("name")}</Label>
        <Input
          id="clientName"
          dir={textDirection(name)}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={160}
        />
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
      <div>
        <Button type="submit" disabled={pending} data-testid="client-submit">
          {t("create")}
        </Button>
      </div>
    </form>
  );
}
