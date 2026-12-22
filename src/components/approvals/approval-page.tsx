"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { type Answer, ApprovalItem, type Draft } from "@/components/approvals/approval-item";
import { ApprovalUnavailable } from "@/components/approvals/approval-unavailable";
import { tapClass } from "@/components/approvals/unsent-note";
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
const NO_DRAFT: Draft = { open: false, text: "" };
const RELOADED = "approval-reloaded";

// Whether the page may reload by itself: once in this tab for each link, so a server that goes on
// refusing never makes it reload over and over. A few characters tell links apart and open nothing.
function mayReload(token: string): boolean {
  try {
    const link = token.slice(0, 12);
    if (sessionStorage.getItem(RELOADED) === link) return false;
    sessionStorage.setItem(RELOADED, link);
    return true;
  } catch {
    return false;
  }
}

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
  // Why no answer can come from this page any more: a deploy replaced the server's actions, or the
  // visitor has signed in as one of the agency's team since it was read.
  const [closed, setClosed] = useState<"stale" | "team" | null>(null);
  // Kept here until the answer is in, so neither a failed request nor a link that ends loses a text.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [confirming, setConfirming] = useState(false);
  const inFlight = useRef(false);
  const [asking, startAsking] = useTransition();
  // Asks first and reads the page again only when there is something new, so a reading that fails
  // leaves this page as it is and is tried again.
  usePoll(page.preparing && !asking, PREPARING_MS, () =>
    startAsking(async () => {
      try {
        const state = await approvalStateAction(token);
        setClosed(null);
        if (state === "changed") router.refresh();
      } catch (e) {
        if (!unstable_isUnrecognizedActionError(e)) return;
        if (mayReload(token)) window.location.reload();
        else setClosed("stale");
      }
    }),
  );

  const { brand, posts } = page;
  const answerOf = (id: string): Answer | null => {
    const post = posts.find((p) => p.id === id);
    return post?.decision ? { decision: post.decision, note: post.note } : (given[id] ?? null);
  };
  // A request that went through is shown as the answer, not as unsent.
  const unsentOf = (id: string): string | null => {
    const { open, text } = drafts[id] ?? NO_DRAFT;
    return open && text.trim() && text.trim() !== answerOf(id)?.note ? text.trim() : null;
  };
  if (gone)
    return (
      <ApprovalUnavailable
        unsent={posts.flatMap((p) => {
          const text = unsentOf(p.id);
          return text ? [{ id: p.id, title: p.content.topic?.trim() || t("untitled"), text }] : [];
        })}
      />
    );

  const canAnswer = !page.team && !closed;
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
      else if (res.error === "not_allowed") setClosed("team");
      else setProblem({ ids, text: t(res.error === "already_answered" ? (ids.length > 1 ? "someAnswered" : "alreadyAnswered") : res.error === "invalid_input" && decision === "changes" ? "noteNeeded" : "failed") });
    } catch (e) {
      if (unstable_isUnrecognizedActionError(e)) setClosed("stale");
      // Nothing came back: what was typed is still there to send again.
      else setProblem({ ids, text: t("failed") });
    } finally {
      inFlight.current = false;
      setSending([]);
    }
  }

  const reload = (
    <div role="alert" className="flex basis-full flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm font-medium" data-testid="approval-stale">
      <p className="min-w-48 flex-1">{t("stale")}</p>
      <Button type="button" className={tapClass} style={approveStyle} onClick={() => window.location.reload()} data-testid="approval-reload">
        {t("reload")}
      </Button>
    </div>
  );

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
        {page.team && (
          <p className="rounded-2xl border bg-muted p-4 text-sm" data-testid="approval-team-note">
            {t("team")}
          </p>
        )}
        {page.preparing ? (
          <>
            <p role="status" className="rounded-2xl border bg-muted p-6 text-center" data-testid="approval-preparing">
              {t("preparing")}
            </p>
            {closed === "stale" && reload}
          </>
        ) : (
          <ol className="flex flex-col gap-5">
            {posts.map((p) => (
              <ApprovalItem
                key={p.id}
                post={p}
                answer={answerOf(p.id)}
                draft={drafts[p.id] ?? NO_DRAFT}
                unsent={unsentOf(p.id)}
                canAnswer={canAnswer}
                // One for several posts is told beside the button that sent them.
                problem={problem?.ids.length === 1 && problem.ids[0] === p.id ? problem.text : null}
                sending={sending.includes(p.id)}
                busy={busy}
                approveStyle={approveStyle}
                onDraft={(draft) => setDrafts((d) => ({ ...d, [p.id]: draft }))}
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
            {canAnswer && remaining.length > 1 && (
              <Button type="button" variant="outline" className={tapClass} disabled={busy} onClick={() => setConfirming(true)} data-testid="approval-approve-all">
                {t(sending.length > 1 ? "sending" : "approveAll")}
              </Button>
            )}
            {problem && problem.ids.length > 1 && (
              <p role="alert" className="basis-full text-sm font-medium text-destructive" data-testid="approval-all-problem">
                {problem.text}
              </p>
            )}
            {/* In the bar, which is in sight wherever the button was. */}
            {closed === "stale" && reload}
            {closed === "team" && !page.team && (
              <p role="alert" className="basis-full text-sm font-medium" data-testid="approval-team-note">
                {t("team")}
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
