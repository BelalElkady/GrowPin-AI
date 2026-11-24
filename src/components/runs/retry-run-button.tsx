"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import { retryRunAction } from "@/lib/runs/actions";

export function RetryRunButton({ runId }: { runId: string }) {
  const t = useTranslations("runs.detail");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        disabled={pending}
        data-testid="run-retry"
        onClick={() =>
          startTransition(async () => {
            const res = await retryRunAction(locale, runId);
            if (!res.ok) toast.error(te(res.error));
          })
        }
      >
        {t("retry")}
      </Button>
      <span className="max-w-64 text-end text-xs text-muted-foreground">{t("retryHint")}</span>
    </div>
  );
}
