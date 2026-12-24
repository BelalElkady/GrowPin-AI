"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { ContactGate, ContactPicker, useApprovalOptions } from "@/components/approvals/contact-picker";
import { LinkPanel } from "@/components/approvals/link-panel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { approvalLinkAction, createApprovalLinkAction } from "@/lib/approvals/actions";
import type { ApprovalLink } from "@/lib/approvals/queries";
import { clientTabHref } from "@/lib/clients/tabs";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";

// `base` is the edit of each post the person saw when they chose it.
export type SendRequest = { agencyId: string; clientId: string; zone: string; posts: { id: string; base: number; topic: string }[] };
type Sent = { id: string; link: ApprovalLink | null };

// Creates one link for posts of one client, then shows it, ready to copy or send. `request` is null
// while the dialog is closed.
export function SendDialog({ request, onClose, onSent }: { request: SendRequest | null; onClose: () => void; onSent?: () => void }) {
  const t = useTranslations("approvals.send");
  const [sent, setSent] = useState<Sent | null>(null);
  function close() {
    setSent(null);
    onClose();
  }
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" data-testid="send-dialog">
        <DialogHeader>
          <DialogTitle>{t(sent ? "createdTitle" : "action")}</DialogTitle>
          <DialogDescription>{t(sent ? "createdHint" : "hint")}</DialogDescription>
        </DialogHeader>
        {request &&
          (sent ? (
            <>
              <LinkPanel linkId={sent.id} initial={sent.link} zone={request.zone} canEdit />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={close} data-testid="send-done">
                  {t("done")}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <SendForm
              request={request}
              onSent={(s) => {
                setSent(s);
                onSent?.();
              }}
            />
          ))}
      </DialogContent>
    </Dialog>
  );
}

function SendForm({ request, onSent }: { request: SendRequest; onSent: (sent: Sent) => void }) {
  const t = useTranslations("approvals");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const tco = useTranslations("content");
  const locale = useLocale() as Locale;
  const options = useApprovalOptions(request.clientId);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [notReady, setNotReady] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotReady([]);
    startTransition(async () => {
      try {
        const res = await createApprovalLinkAction(
          locale,
          options.contact,
          request.posts.map((p) => ({ id: p.id, base: p.base })),
        );
        if (!res.ok) {
          setError(res.error);
          if ("posts" in res) setNotReady(res.posts);
          return;
        }
        // The link exists from here on: the panel reads it again if this reading fails.
        onSent({ id: res.data.id, link: await approvalLinkAction(res.data.id).catch(() => null) });
      } catch {
        setError("unknown");
      }
    });
  }

  // Told before anything is filled in, and again if the kit is gone by the time of sending.
  if ((options.options && options.options !== "failed" && !options.options.brandKit) || error === "brand_kit_missing")
    return (
      <div className="flex flex-col items-start gap-3" data-testid="send-needs-brand">
        <p>{t("send.needsBrand")}</p>
        <Button asChild>
          <Link href={clientTabHref(request.agencyId, request.clientId, "profile", "client-brand")}>{t("send.openBrandKit")}</Link>
        </Button>
      </div>
    );
  // Nothing was sent. Only reading the posts again gets past this, so there is no other way on.
  if (error === "post_conflict")
    return (
      <div role="alert" className="flex flex-col items-start gap-3" data-testid="send-conflict">
        <p>{t("send.conflict", { count: request.posts.length })}</p>
        <Button type="button" onClick={() => window.location.reload()} data-testid="send-read-again">
          {t("send.readAgain")}
        </Button>
      </div>
    );
  return (
    <ContactGate options={options}>
      <form onSubmit={create} className="flex min-w-0 flex-col gap-4" data-testid="send-form">
        <div className="flex min-w-0 flex-col gap-1.5">
          <p className="font-medium">{t("send.posts", { count: request.posts.length })}</p>
          <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-xl border p-2">
            {request.posts.map((p) => {
              const topic = p.topic || tco("untitled");
              return (
                <li key={p.id} dir={textDirection(topic)} className="align-page shrink-0 truncate" data-testid="send-post">
                  {topic}
                </li>
              );
            })}
          </ul>
        </div>
        <ContactPicker options={options} label={t("contact")} disabled={pending} />
        {notReady.length > 0 ? (
          <div role="alert" className="flex flex-col gap-1 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2" data-testid="send-not-ready">
            <p>{t("send.notReady")}</p>
            <ul className="list-inside list-disc">
              {request.posts
                .filter((p) => notReady.includes(p.id))
                .map((p) => (
                  <li key={p.id}>
                    <Link href={`/app/${request.agencyId}/content/${p.id}`} className="underline underline-offset-4">
                      <bdi>{p.topic || tco("untitled")}</bdi>
                    </Link>
                  </li>
                ))}
            </ul>
          </div>
        ) : (
          error && (
            <p role="alert" className="text-destructive" data-testid="send-error">
              {te(error)}
            </p>
          )
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {tc("cancel")}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={pending || !options.contact} data-testid="send-create">
            {t(pending ? "send.creating" : "send.create")}
          </Button>
        </DialogFooter>
      </form>
    </ContactGate>
  );
}
