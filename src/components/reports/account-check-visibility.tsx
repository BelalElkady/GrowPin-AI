"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { setAccountCheckVisibilityAction } from "@/lib/reports/actions";

// The agency's choice to show the account check on the client's shared page. Off until ticked.
export function AccountCheckVisibility({ runId, visible }: { runId: string; visible: boolean }) {
  const t = useTranslations("reports.accountCheck");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [checked, setChecked] = useState(visible);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    setError(null);
    setChecked(next);
    startTransition(async () => {
      const res = await setAccountCheckVisibilityAction(locale, runId, next);
      if (!res.ok) {
        setChecked(!next);
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Checkbox
          id="account-check-visible"
          data-testid="account-check-visible"
          checked={checked}
          disabled={pending}
          onCheckedChange={(v) => change(v === true)}
        />
        <Label htmlFor="account-check-visible" className="text-sm font-normal">
          {t("visible")}
        </Label>
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert" data-testid="account-check-visible-error">
          {te(error)}
        </p>
      )}
    </div>
  );
}
