import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { RunStatus } from "@/lib/runs/queries";

const VARIANT: Record<RunStatus, "default" | "secondary" | "destructive" | "outline"> = {
  draft: "outline",
  queued: "outline",
  running: "secondary",
  waiting_for_input: "secondary",
  needs_revision: "destructive",
  blocked: "destructive",
  failed: "destructive",
  cancelled: "outline",
  completed: "default",
};

export function RunStatusBadge({ status, testId }: { status: RunStatus; testId?: string }) {
  const t = useTranslations("runs.status");
  return (
    <Badge variant={VARIANT[status]} data-testid={testId}>
      {t(status)}
    </Badge>
  );
}
