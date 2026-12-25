"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { RoleSelect } from "@/components/team/role-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import type { AgencyRole } from "@/lib/agency/permissions";
import type { ErrorCode } from "@/lib/errors";
import { inviteMemberAction } from "@/lib/team/actions";

export function InviteDialog({
  agencyId,
  roles,
}: {
  agencyId: string;
  roles: AgencyRole[];
}) {
  const t = useTranslations("team");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AgencyRole>(
    roles.includes("strategist") ? "strategist" : roles[0],
  );
  const [error, setError] = useState<ErrorCode | null>(null);
  const [result, setResult] = useState<{
    link: string;
    emailSent: boolean;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setEmail("");
      setError(null);
      setResult(null);
      setCopied(false);
    }
  }

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await inviteMemberAction(locale, agencyId, { email, role });
      if (res.ok) setResult(res.data);
      else setError(res.error);
    });
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.link);
      setCopied(true);
    } catch {
      // Clipboard may be unavailable; the link stays selectable in the field.
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" data-testid="invite-open">
          {t("invite")}
        </Button>
      </DialogTrigger>
      <DialogContent data-testid="invite-dialog">
        <DialogHeader>
          <DialogTitle>{t("inviteDialog.title")}</DialogTitle>
          <DialogDescription>{t("inviteDialog.description")}</DialogDescription>
        </DialogHeader>
        {result ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm">{t("inviteDialog.linkReady")}</p>
            <Input
              readOnly
              value={result.link}
              data-testid="invite-link"
              onFocus={(e) => e.currentTarget.select()}
              dir="ltr"
            />
            <p
              className="text-xs text-muted-foreground"
              data-testid="invite-email-status"
            >
              {result.emailSent
                ? t("inviteDialog.emailSent")
                : t("inviteDialog.emailNotSent")}
            </p>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={copy}
                data-testid="invite-copy"
              >
                {copied ? t("inviteDialog.copied") : t("inviteDialog.copy")}
              </Button>
              <Button
                type="button"
                onClick={() => onOpenChange(false)}
                data-testid="invite-done"
              >
                {t("inviteDialog.done")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="inviteEmail">{t("inviteDialog.email")}</Label>
              <Input
                id="inviteEmail"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="off"
                dir="ltr"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="inviteRole">{t("inviteDialog.role")}</Label>
              <RoleSelect
                id="inviteRole"
                inForm
                testId="invite-role"
                value={role}
                options={roles}
                onChange={setRole}
              />
            </div>
            {error && (
              <p
                role="alert"
                data-testid="invite-error"
                className="text-sm text-destructive"
              >
                {te(error)}
              </p>
            )}
            <DialogFooter>
              <Button
                type="submit"
                disabled={pending}
                data-testid="invite-submit"
              >
                {t("inviteDialog.submit")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
