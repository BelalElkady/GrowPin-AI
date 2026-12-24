"use client";

import { RotateCcwIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Locale } from "@/i18n/routing";
import { resetProjectBrandKitAction } from "@/lib/brand/actions";
import type { ErrorCode } from "@/lib/errors";

// Takes a project back to its agency's brand kit. Asks first: its own kit is deleted.
export function ResetBrandKit({ clientId, disabled }: { clientId: string; disabled: boolean }) {
  const t = useTranslations("brandKit");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const reset = () =>
    startTransition(async () => {
      setError(null);
      const res = await resetProjectBrandKitAction(locale, clientId);
      if (!res.ok) return setError(res.error);
      setOpen(false);
      toast.success(t("resetDone"));
    });
  return (
    <>
      <Button type="button" variant="outline" disabled={disabled} onClick={() => setOpen(true)} className="self-start" data-testid="brand-reset">
        <RotateCcwIcon aria-hidden />
        {t("reset")}
      </Button>
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("resetTitle")}</DialogTitle>
            <DialogDescription>{t("resetConfirm")}</DialogDescription>
          </DialogHeader>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {te(error)}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {tc("cancel")}
              </Button>
            </DialogClose>
            <Button type="button" variant="destructive" disabled={pending} onClick={reset} data-testid="brand-reset-confirm">
              {t("reset")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
