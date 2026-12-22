import { useTranslations } from "next-intl";
import { UnsentNote } from "@/components/approvals/unsent-note";

// The same for an unknown, a withdrawn and an expired link. No agency is named: nothing says whether
// the link ever existed. A page that was open when its link ended also gives back what its reader had
// typed and not sent.
export function ApprovalUnavailable({ unsent = [] }: { unsent?: { id: string; title: string; text: string }[] }) {
  const t = useTranslations("approvals.page");
  return (
    <div className="light flex min-h-screen items-center justify-center bg-background p-6 text-foreground" data-testid="approval-unavailable">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div role="status" className="flex flex-col gap-2 text-center">
          <h1 className="text-xl font-semibold">{t("unavailableTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("unavailableBody")}</p>
        </div>
        {unsent.map((n) => (
          <UnsentNote key={n.id} title={n.title} text={n.text} />
        ))}
      </div>
    </div>
  );
}
