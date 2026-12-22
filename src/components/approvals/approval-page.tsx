"use client";

import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { type Answer, ApprovalItem, tapClass } from "@/components/approvals/approval-item";
import { ApprovalUnavailable } from "@/components/approvals/approval-unavailable";
import { usePoll } from "@/components/approvals/use-poll";
import { BrandFooter, BrandHeader } from "@/components/brand/brand-preview";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { approvalStateAction, decideApprovalAction } from "@/lib/approvals/actions";
import type { ApprovalPage } from "@/lib/approvals/queries";
import type { Decision } from "@/lib/approvals/validate";
import { readableOn } from "@/lib/brand/colors";

const PREPARING_MS = 5000;
const bdi = (chunks: React.ReactNode) => <bdi>{chunks}</bdi>;

// What an agency's client sees: always light, the agency's own brand and no other. It reads nothing
// into the client opening it; only their buttons record an answer.
export function ApprovalPageView({ token, page }: { token: string; page: ApprovalPage }) {
  const t = useTranslations("approvals.page");
  const router = useRouter();
  // Answers given here, shown at once; the page's own reading of them wins.
  const [given, setGiven] = useState<Record<string, Answer>>({});
  const [sending, setSending] = useState<string[]>([]);
  const [problem, setProblem] = useState<{ ids: string[]; text: string } | null>(null);
  const [said, setSaid] = useState("");
  const [gone, setGone] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const inFlight = useRef(false);
  const [asking, startAsking] = useTransition();
  // Asks first and reads the page again only when there is something new, so a reading that fails
  // leaves this page as it is and is tried again.
  usePoll(page.preparing && !asking, PREPARING_MS, () =>
    startAsking(async () => {
      if ((await approvalStateAction(token).catch(() => "failed")) === "changed") router.refresh();
    }),
  );

  if (gone) return <ApprovalUnavailable />;

  const { brand, posts } = page;
  const answerOf = (id: string): Answer | null => {
    const post = posts.find((p) => p.id === id);
    return post?.decision ? { decision: post.decision, note: post.note } : (given[id] ?? null);
  };
  const remaining = posts.filter((p) => !answerOf(p.id)).map((p) => p.id);
  const answered = posts.length - remaining.length;
  const busy = sending.length > 0;
  const approveStyle = { backgroundColor: brand.primaryColor, color: readableOn(brand.primaryColor), borderColor: "color-mix(in oklab, currentColor 25%, transparent)", boxShadow: "none" };

  async function decide(ids: string[], decision: Decision, note: string | null) {
    // A second tap can come before the buttons are drawn as disabled.
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(ids);
    setProblem(null);
    setSaid("");
    try {
      const res = await decideApprovalAction(page.language as Locale, token, ids, decision, note);
      if (res.ok) {
        setGiven((g) => ({ ...g, ...Object.fromEntries(ids.map((id) => [id, { decision, note: note?.trim() || null }])) }));
        setSaid(`${t(decision === "approved" ? "approved" : "changesRequested")}. ${t("progress", { answered: answered + ids.length, total: posts.length })}`);
      } else if (res.error === "link_unavailable") setGone(true);
      else setProblem({ ids, text: t(res.error === "already_answered" ? (ids.length > 1 ? "someAnswered" : "alreadyAnswered") : res.error === "invalid_input" && decision === "changes" ? "noteNeeded" : "failed") });
    } catch {
      // Nothing came back: what was typed is still there to send again.
      setProblem({ ids, text: t("failed") });
    } finally {
      inFlight.current = false;
      setSending([]);
    }
  }

  return (
    <div className="light flex min-h-screen flex-col bg-background text-foreground" data-testid="approval-page">
      <BrandHeader kit={brand} />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 p-4 sm:p-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-2xl font-bold wrap-anywhere" data-testid="approval-heading">
            {page.preparing ? t.rich("headingPreparing", { client: page.clientName, bdi }) : t.rich("heading", { client: page.clientName, count: posts.length, bdi })}
          </h1>
          <p className="text-sm text-muted-foreground wrap-anywhere">{t.rich("recordedUnder", { name: page.contactName, bdi })}</p>
          {posts.some((p) => p.scheduledTime) && (
            <p className="text-sm text-muted-foreground">{t.rich("zone", { zone: page.timeZone, bdi: (chunks) => <bdi dir="ltr">{chunks}</bdi> })}</p>
          )}
        </div>
        {page.preparing ? (
          <p role="status" className="rounded-2xl border bg-muted p-6 text-center" data-testid="approval-preparing">
            {t("preparing")}
          </p>
        ) : (
          <ol className="flex flex-col gap-5">
            {posts.map((p) => (
              <ApprovalItem
                key={p.id}
                post={p}
                answer={answerOf(p.id)}
                // One for several posts is told beside the button that sent them.
                problem={problem?.ids.length === 1 && problem.ids[0] === p.id ? problem.text : null}
                sending={sending.includes(p.id)}
                busy={busy}
                approveStyle={approveStyle}
                onDecide={(decision, note) => void decide([p.id], decision, note)}
              />
            ))}
          </ol>
        )}
        <p role="status" className="sr-only" data-testid="approval-said">
          {said}
        </p>
      </main>
      <BrandFooter kit={brand} />
      {!page.preparing && (
        <div className="sticky bottom-0 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <p className="text-sm font-medium" data-testid="approval-progress">
              {remaining.length === 0 ? t("allAnswered") : t("progress", { answered, total: posts.length })}
            </p>
            {remaining.length > 1 && (
              <Button type="button" variant="outline" className={tapClass} disabled={busy} onClick={() => setConfirming(true)} data-testid="approval-approve-all">
                {t(sending.length > 1 ? "sending" : "approveAll")}
              </Button>
            )}
            {problem && problem.ids.length > 1 && (
              <p role="alert" className="basis-full text-sm font-medium text-destructive" data-testid="approval-all-problem">
                {problem.text}
              </p>
            )}
          </div>
        </div>
      )}

      <Dialog open={confirming} onOpenChange={setConfirming}>
        {/* Drawn outside the page's own light area, so it is told to be light too. */}
        <DialogContent className="light" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle className="leading-snug">{t("approveAllTitle", { count: remaining.length })}</DialogTitle>
            <DialogDescription>{t("approveAllHint")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" className={tapClass}>
                {t("cancel")}
              </Button>
            </DialogClose>
            <Button
              type="button"
              className={tapClass}
              style={approveStyle}
              data-testid="approval-approve-all-confirm"
              onClick={() => {
                setConfirming(false);
                void decide(remaining, "approved", null);
              }}
            >
              {t("approveAllYes", { count: remaining.length })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
