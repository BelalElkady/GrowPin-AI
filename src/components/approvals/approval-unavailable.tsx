import { useTranslations } from "next-intl";

// The same for an unknown, a withdrawn and an expired link. No agency is named: nothing says whether
// the link ever existed.
export function ApprovalUnavailable() {
  const t = useTranslations("approvals.page");
  return (
    <div className="light flex min-h-screen items-center justify-center bg-background p-6 text-foreground" data-testid="approval-unavailable">
      <div role="status" className="flex max-w-md flex-col gap-2 text-center">
        <h1 className="text-xl font-semibold">{t("unavailableTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("unavailableBody")}</p>
      </div>
    </div>
  );
}
