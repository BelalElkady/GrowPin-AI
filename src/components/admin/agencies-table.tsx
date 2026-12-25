"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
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
import { NativeSelect } from "@/components/ui/native-select";
import type { Locale } from "@/i18n/routing";
import { grantPlanAction, revokeGrantAction } from "@/lib/admin/actions";
import type { AgencyAdminRow } from "@/lib/admin/queries";


function GrantDialog({ agency, plans }: { agency: AgencyAdminRow; plans: { key: string; name: string }[] }) {
  const t = useTranslations("admin.agencies");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  const [planKey, setPlanKey] = useState(plans[0]?.key ?? "");
  const [reason, setReason] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await grantPlanAction(locale, { agencyId: agency.agencyId, planKey, reason, endsAt });
      if (res.ok) {
        toast.success(t("granted"));
        setOpen(false);
        setReason("");
        setEndsAt("");
      } else setError(te(res.error));
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" data-testid={`grant-open-${agency.agencyId}`}>
          {t("grant")}
        </Button>
      </DialogTrigger>
      <DialogContent data-testid="grant-dialog">
        <DialogHeader>
          <DialogTitle>{t("grantTitle", { name: agency.name })}</DialogTitle>
          <DialogDescription>{t("grantDescription")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="grantPlan">{t("plan")}</Label>
            <NativeSelect id="grantPlan" value={planKey} onChange={(e) => setPlanKey(e.target.value)} data-testid="grant-plan">
              {plans.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="grantReason">{t("reason")}</Label>
            <Input id="grantReason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} data-testid="grant-reason" />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="grantEnds">{t("endsAt")}</Label>
            <Input id="grantEnds" type="date" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} data-testid="grant-ends" />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive" data-testid="grant-error">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" disabled={pending || !reason.trim()} onClick={submit} data-testid="grant-submit">
            {t("grantSubmit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RevokeButton({ grantId }: { grantId: string }) {
  const t = useTranslations("admin.agencies");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [pending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={pending}
      data-testid={`revoke-${grantId}`}
      onClick={() =>
        startTransition(async () => {
          const res = await revokeGrantAction(locale, grantId);
          if (res.ok) toast.success(t("revoked"));
          else toast.error(te(res.error));
        })
      }
    >
      {t("revoke")}
    </Button>
  );
}

export function AgenciesTable({ agencies, plans }: { agencies: AgencyAdminRow[]; plans: { key: string; name: string }[] }) {
  const t = useTranslations("admin.agencies");
  if (agencies.length === 0) return <p className="text-sm text-muted-foreground">{t("empty")}</p>;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm" data-testid="agencies-table">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("agency")}</th>
            <th className="px-3 py-2 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("plan")}</th>
            <th className="px-3 py-2 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("runs")}</th>
            <th className="px-3 py-2 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("clients")}</th>
            <th className="px-3 py-2 text-start font-mono rtl:font-sans text-[11px] font-medium uppercase ltr:tracking-wider">{t("seats")}</th>
            <th className="px-3 py-2" />
          </tr>
        </thead>
        <tbody>
          {agencies.map((a) => (
            <tr key={a.agencyId} className="border-t" data-testid={`agency-row-${a.agencyId}`}>
              <td className="px-3 py-2"><bdi>{a.name}</bdi></td>
              <td className="px-3 py-2" data-testid={`agency-plan-${a.agencyId}`}>
                {a.planKey}
                <span className="text-xs text-muted-foreground"> ({t(`source.${a.source}`)})</span>
              </td>
              <td className="px-3 py-2" dir="ltr">{a.runsUsed} / {a.runsLimit}</td>
              <td className="px-3 py-2">{a.clientsUsed}</td>
              <td className="px-3 py-2">{a.seatsUsed}</td>
              <td className="flex justify-end gap-1 px-3 py-2">
                <GrantDialog agency={a} plans={plans} />
                {a.grantId && <RevokeButton grantId={a.grantId} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
