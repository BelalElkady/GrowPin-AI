"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, useTransition } from "react";
import { usePoll } from "@/components/approvals/use-poll";
import { Button } from "@/components/ui/button";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { startWebsiteFillAction } from "@/lib/website/actions";
import type { WebsiteFill } from "@/lib/website/fill";

const POLL_MS = 3000;

// Says how reading the project's website is going, starts it when it has not been read, and looks
// for the answers until they are in.
export function WebsiteFillNote({ clientId, fill }: { clientId: string; fill: WebsiteFill }) {
  const t = useTranslations("projects.setup.fill");
  const tw = useTranslations("knowledge.website");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<"wait" | "refused" | null>(null);
  const starting = fill.state === "start";
  const waiting = problem !== "refused" && (starting || fill.state === "reading");

  const start = useCallback(async () => {
    try {
      const res = await startWebsiteFillAction(locale, clientId);
      return res.ok ? (res.data.started ? "started" : "wait") : "refused";
    } catch {
      return "refused";
    }
  }, [locale, clientId]);

  function retry() {
    startTransition(async () => {
      const outcome = await start();
      setProblem(outcome === "started" ? null : outcome);
      router.refresh();
    });
  }

  useEffect(() => {
    if (!starting) return;
    let cancelled = false;
    void start().then((outcome) => {
      if (!cancelled && outcome === "refused") setProblem("refused");
    });
    return () => {
      cancelled = true;
    };
  }, [starting, start]);

  usePoll(waiting, POLL_MS, () => {
    // A corrected address may have to wait a few seconds for its turn, so it is asked for again.
    if (starting) void start().then(() => router.refresh());
    else router.refresh();
  });

  if (fill.state === "none") return null;
  const text = () => {
    if (waiting) return t("reading");
    if (fill.state === "ready") return t(Object.keys(fill.answers).length > 0 ? "ready" : "readyEmpty");
    if (fill.state === "unreadable") return t("unreadable", { reason: tw(`errors.${tw.has(`errors.${fill.reason}`) ? fill.reason : "unreachable"}`) });
    return t("failed");
  };
  return (
    <div
      data-testid="website-fill"
      data-state={waiting ? "reading" : fill.state}
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-muted/40 p-4 text-sm"
    >
      <p role="status" className={waiting ? "min-w-0 flex-1 motion-safe:animate-pulse" : "min-w-0 flex-1"}>
        {text()}
        {problem === "wait" && !waiting && <span className="block text-muted-foreground">{tw("wait")}</span>}
      </p>
      {!waiting && fill.state !== "ready" && (
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={retry} data-testid="website-fill-retry">
          {t("retry")}
        </Button>
      )}
    </div>
  );
}
