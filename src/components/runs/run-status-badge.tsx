import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { RunStatus } from "@/lib/runs/queries";
import { cn } from "@/lib/utils";

type Tone = "active" | "success" | "warning" | "destructive" | "muted";

// One tone per kind of state, so a glance tells "working", "done", "your turn" and "stopped" apart.
const TONE: Record<RunStatus, Tone> = {
  draft: "muted",
  queued: "muted",
  running: "active",
  waiting_for_input: "warning",
  needs_revision: "destructive",
  blocked: "destructive",
  failed: "destructive",
  cancelled: "muted",
  completed: "success",
};

const DOT: Record<Tone, string> = {
  active: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  destructive: "bg-destructive",
  muted: "bg-muted-foreground/60",
};

export function RunStatusBadge({ status, testId }: { status: RunStatus; testId?: string }) {
  const t = useTranslations("runs.status");
  const tone = TONE[status];
  return (
    <Badge variant={tone} data-testid={testId}>
      <span aria-hidden className="relative flex size-1.5 shrink-0">
        {status === "running" && (
          <span className="absolute inline-flex size-full rounded-full bg-primary opacity-70 motion-safe:animate-ping" />
        )}
        <span className={cn("relative inline-flex size-1.5 rounded-full", DOT[tone])} />
      </span>
      {t(status)}
    </Badge>
  );
}
