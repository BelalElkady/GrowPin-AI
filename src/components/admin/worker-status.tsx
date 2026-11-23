import { useFormatter, useTranslations } from "next-intl";
import type { WorkerStatus } from "@/lib/admin/queries";
import { STUCK_QUEUE_SECONDS, workerHealth } from "@/lib/admin/worker-health";

// Is the worker alive, and is work piling up? Counts and ages only.
export function WorkerStatusView({ status }: { status: WorkerStatus }) {
  const t = useTranslations("admin.monitoring.worker");
  const format = useFormatter();
  const health = workerHealth(status.seconds_since_seen);
  const stuck = (status.oldest_queued_seconds ?? 0) > STUCK_QUEUE_SECONDS && health !== "ok";
  const tone = health === "ok" ? "text-emerald-600" : health === "slow" ? "text-amber-600" : "text-destructive";
  return (
    <section className="flex flex-col gap-3" data-testid="worker-status" data-health={health}>
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className={`text-sm font-medium ${tone}`} data-testid="worker-health">
        {t(`health.${health}`)}
        {status.last_seen ? ` · ${t("lastSeen", { time: format.relativeTime(new Date(status.last_seen)) })}` : ""}
      </p>
      {stuck && (
        <p className="text-sm text-destructive" role="alert" data-testid="worker-stuck">
          {t("stuck")}
        </p>
      )}
      <ul className="grid gap-2 text-sm sm:grid-cols-5">
        {(
          [
            ["queuedRuns", status.queued_runs],
            ["runningRuns", status.running_runs],
            ["pendingDigests", status.pending_digests],
            ["waitingPdfs", status.waiting_pdfs],
          ] as const
        ).map(([k, n]) => (
          <li key={k} className="flex flex-col rounded-lg border p-3">
            <span className="text-xs text-muted-foreground">{t(k)}</span>
            <span className="text-xl font-semibold" dir="ltr">{n}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
