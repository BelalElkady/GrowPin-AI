"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

// The page could not be read: a passing fault, not a link that ended.
export default function ApprovalError({ retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("approvals.page");
  return (
    <div className="light flex min-h-screen items-center justify-center bg-background p-6 text-foreground" data-testid="approval-error">
      <div role="alert" className="flex max-w-md flex-col items-center gap-3 text-center">
        <h1 className="text-xl font-semibold">{t("errorTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("errorBody")}</p>
        <Button type="button" variant="outline" className="h-12 px-5" onClick={() => retry()}>
          {t("tryAgain")}
        </Button>
      </div>
    </div>
  );
}
