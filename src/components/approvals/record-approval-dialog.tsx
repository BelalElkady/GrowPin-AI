"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ContactGate, ContactPicker, useApprovalOptions } from "@/components/approvals/contact-picker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { recordApprovalAction } from "@/lib/approvals/actions";
import { NOTE_MAX } from "@/lib/approvals/validate";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";

// `base` is the edit that was on screen when the dialog opened: what the person says was approved.
export type RecordRequest = { postId: string; clientId: string; base: number };

export function RecordApprovalDialog({ request, onClose }: { request: RecordRequest | null; onClose: () => void }) {
  const t = useTranslations("approvals.record");
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" data-testid="record-dialog">
        <DialogHeader>
          <DialogTitle>{t("action")}</DialogTitle>
          <DialogDescription>{t("hint")}</DialogDescription>
        </DialogHeader>
        {request && <RecordForm request={request} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  );
}

function RecordForm({ request, onClose }: { request: RecordRequest; onClose: () => void }) {
  const t = useTranslations("approvals.record");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const options = useApprovalOptions(request.clientId);
  const [note, setNote] = useState("");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function record(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      try {
        const res = await recordApprovalAction(locale, request.postId, options.contact, request.base, note);
        if (!res.ok) return setError(res.error);
        toast.success(t("done"));
        onClose();
      } catch {
        setError("unknown");
      }
    });
  }

  if (error === "post_conflict")
    return (
      <div role="alert" className="flex flex-col items-start gap-3" data-testid="record-conflict">
        <p>{t("conflict")}</p>
        <Button type="button" onClick={() => window.location.reload()} data-testid="record-read-again">
          {t("readAgain")}
        </Button>
      </div>
    );
  return (
    <ContactGate options={options}>
      <form onSubmit={record} className="flex flex-col gap-4" data-testid="record-form">
        <ContactPicker options={options} label={t("contact")} disabled={pending} />
        <div className="flex flex-col gap-2">
          <Label htmlFor="recordNote">{t("note")}</Label>
          <textarea
            id="recordNote"
            rows={3}
            maxLength={NOTE_MAX}
            dir={textDirection(note)}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-xl border border-input bg-transparent px-3.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          />
        </div>
        {error && (
          <p role="alert" className="text-destructive">
            {te(error)}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {tc("cancel")}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={pending || !options.contact} data-testid="record-submit">
            {t("submit")}
          </Button>
        </DialogFooter>
      </form>
    </ContactGate>
  );
}
