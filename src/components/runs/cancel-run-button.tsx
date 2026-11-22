"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import { cancelRunAction } from "@/lib/runs/actions";

export function CancelRunButton({ runId }: { runId: string }) {
  const t = useTranslations("runs.detail");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      disabled={pending}
      data-testid="run-cancel"
      onClick={() =>
        startTransition(async () => {
          const res = await cancelRunAction(locale, runId);
          if (!res.ok) toast.error(te(res.error));
        })
      }
    >
      {t("cancel")}
    </Button>
  );
}
