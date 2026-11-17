"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { RoleSelect } from "@/components/team/role-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Locale } from "@/i18n/routing";
import {
  type AgencyRole,
  assignableRoles,
  canChangeMember,
} from "@/lib/agency/permissions";
import type { ActionResult } from "@/lib/errors";
import type { ErrorCode } from "@/lib/errors";
import { changeRoleAction, removeMemberAction } from "@/lib/team/actions";

export type TeamMember = {
  userId: string;
  email: string;
  fullName: string;
  role: AgencyRole;
  joinedAt: string;
};

export function MemberList({
  agencyId,
  members,
  myUserId,
  myRole,
}: {
  agencyId: string;
  members: TeamMember[];
  myUserId: string;
  myRole: AgencyRole;
}) {
  const t = useTranslations("team");
  const te = useTranslations("errors");
  const tCommon = useTranslations("common");
  const locale = useLocale() as Locale;
  const format = useFormatter();
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  // Removing a member (or leaving) is confirmed in a dialog first.
  const [confirming, setConfirming] = useState<TeamMember | null>(null);
  const leaving = confirming?.userId === myUserId;

  function confirmRemoval() {
    if (!confirming) return;
    const userId = confirming.userId;
    setConfirming(null);
    run(() => removeMemberAction(locale, agencyId, userId));
  }

  function run(fn: () => Promise<ActionResult>) {
    setError(null);
    startTransition(async () => {
      // Leaving the agency redirects and never returns.
      const res = await fn();
      if (res && !res.ok) setError(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <p
          role="alert"
          data-testid="team-error"
          className="text-sm text-destructive"
        >
          {te(error)}
        </p>
      )}
      <Table data-testid="member-table">
        <TableHeader>
          <TableRow>
            <TableHead>{t("name")}</TableHead>
            <TableHead>{t("email")}</TableHead>
            <TableHead>{t("role")}</TableHead>
            <TableHead>{t("joined")}</TableHead>
            <TableHead>
              <span className="sr-only">{t("actions")}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((m) => {
            const isMe = m.userId === myUserId;
            const editable = !isMe && canChangeMember(myRole, m.role);
            return (
              <TableRow key={m.userId} data-testid={`member-${m.email}`}>
                <TableCell>
                  <span className="font-medium">{m.fullName || m.email}</span>
                  {isMe && (
                    <Badge variant="secondary" className="ms-2">
                      {t("you")}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{m.email}</TableCell>
                <TableCell>
                  {editable ? (
                    <RoleSelect
                      value={m.role}
                      options={assignableRoles(myRole)}
                      disabled={pending}
                      testId={`role-select-${m.email}`}
                      ariaLabel={t("changeRole")}
                      onChange={(role) =>
                        run(() =>
                          changeRoleAction(locale, agencyId, m.userId, role),
                        )
                      }
                    />
                  ) : (
                    <span data-testid={`role-${m.email}`}>
                      {t(`roles.${m.role}`)}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  {format.dateTime(new Date(m.joinedAt), {
                    dateStyle: "medium",
                    timeZone: "UTC",
                  })}
                </TableCell>
                <TableCell className="text-end">
                  {isMe ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pending}
                      data-testid="leave-agency"
                      onClick={() => setConfirming(m)}
                    >
                      {t("leave")}
                    </Button>
                  ) : (
                    editable && (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={pending}
                        data-testid={`remove-${m.email}`}
                        onClick={() => setConfirming(m)}
                      >
                        {t("remove")}
                      </Button>
                    )
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <Dialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (!open) setConfirming(null);
        }}
      >
        <DialogContent data-testid="confirm-member-dialog">
          <DialogHeader>
            <DialogTitle>
              {t(leaving ? "confirmLeave.title" : "confirmRemove.title")}
            </DialogTitle>
            <DialogDescription>
              {leaving
                ? t("confirmLeave.body")
                : t.rich("confirmRemove.body", {
                    name: confirming?.fullName || confirming?.email || "",
                    bdi: (chunks) => <bdi>{chunks}</bdi>,
                  })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button
                type="button"
                variant="outline"
                data-testid="confirm-member-cancel"
              >
                {tCommon("cancel")}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              data-testid="confirm-member-action"
              onClick={confirmRemoval}
            >
              {t(leaving ? "confirmLeave.confirm" : "confirmRemove.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
