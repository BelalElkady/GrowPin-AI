"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { Locale } from "@/i18n/routing";
import { setClientMembersAction } from "@/lib/clients/actions";
import type { ErrorCode } from "@/lib/errors";

export type AssignableMember = {
  userId: string;
  fullName: string;
  email: string;
};

export function AssignMembersDialog({
  clientId,
  members,
  assigned,
}: {
  clientId: string;
  members: AssignableMember[];
  assigned: string[];
}) {
  const t = useTranslations("clients");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set(assigned));
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setSelected(new Set(assigned));
      setError(null);
    }
  }

  function toggle(id: string, on: boolean) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await setClientMembersAction(locale, clientId, [...selected]);
      if (res.ok) {
        toast.success(t("assignSaved"));
        setOpen(false);
      } else setError(res.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" data-testid="assign-open">
          {t("assign")}
        </Button>
      </DialogTrigger>
      <DialogContent data-testid="assign-dialog">
        <DialogHeader>
          <DialogTitle>{t("assignTitle")}</DialogTitle>
          <DialogDescription>{t("assignDescription")}</DialogDescription>
        </DialogHeader>
        <ul className="flex max-h-72 flex-col gap-3 overflow-y-auto">
          {members.map((m) => (
            <li key={m.userId} className="flex items-center gap-3">
              <Checkbox
                id={`assign-${m.userId}`}
                data-testid={`assign-${m.userId}`}
                checked={selected.has(m.userId)}
                onCheckedChange={(v) => toggle(m.userId, v === true)}
              />
              <label
                htmlFor={`assign-${m.userId}`}
                className="flex flex-col text-sm"
              >
                <span className="font-medium">{m.fullName || m.email}</span>
                <span className="text-xs text-muted-foreground" dir="ltr">
                  {m.email}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {error && (
          <p
            role="alert"
            data-testid="assign-error"
            className="text-sm text-destructive"
          >
            {te(error)}
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            onClick={save}
            disabled={pending}
            data-testid="assign-submit"
          >
            {t("assignSave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
