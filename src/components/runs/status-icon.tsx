import { CheckCircle2Icon, CircleDashedIcon, Loader2Icon, MinusCircleIcon, XCircleIcon } from "lucide-react";
import { cn } from "@/lib/utils";

// A step's state as a small picture, the same in the diagram, its details and the office.
export function StatusIcon({ status }: { status: string }) {
  const c = "size-4 shrink-0";
  if (status === "completed")
    return (
      <CheckCircle2Icon
        className={cn(c, "text-success")}
        aria-hidden
      />
    );
  if (status === "running")
    return (
      <Loader2Icon
        className={cn(c, "text-chart-1 motion-safe:animate-spin")}
        aria-hidden
      />
    );
  if (status === "failed" || status === "incomplete")
    return <XCircleIcon className={cn(c, "text-destructive")} aria-hidden />;
  if (status === "skipped" || status === "cancelled" || status === "blocked")
    return (
      <MinusCircleIcon className={cn(c, "text-muted-foreground")} aria-hidden />
    );
  return (
    <CircleDashedIcon className={cn(c, "text-muted-foreground")} aria-hidden />
  );
}
