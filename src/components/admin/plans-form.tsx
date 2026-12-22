"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { savePlanAction, savePlanPricesAction, savePlanStorageAction } from "@/lib/admin/actions";
import type { PlanRow } from "@/lib/admin/queries";

function PlanCard({ plan }: { plan: PlanRow }) {
  const t = useTranslations("admin.plans");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [v, setV] = useState({
    nameEn: plan.name_en,
    nameAr: plan.name_ar,
    runs: String(plan.runs_per_month),
    clients: String(plan.active_clients),
    seats: String(plan.seats),
    concurrent: String(plan.concurrent_runs),
    active: plan.active,
  });
  const [prices, setPrices] = useState({ usd: plan.price_usd == null ? "" : String(plan.price_usd), egp: plan.price_egp == null ? "" : String(plan.price_egp) });
  const [storage, setStorage] = useState(String(plan.storage_gb));
  const [pending, startTransition] = useTransition();

  function savePrices() {
    const n = (x: string) => (x.trim() === "" ? null : Number(x));
    startTransition(async () => {
      const res = await savePlanPricesAction(locale, { key: plan.key, usd: n(prices.usd), egp: n(prices.egp) });
      if (res.ok) toast.success(t("pricesSaved"));
      else toast.error(te(res.error));
    });
  }
  function saveStorage() {
    startTransition(async () => {
      const res = await savePlanStorageAction(locale, { key: plan.key, gb: Number(storage) });
      if (res.ok) toast.success(t("storageSaved"));
      else toast.error(te(res.error));
    });
  }
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((p) => ({ ...p, [k]: e.target.value }));

  function save() {
    startTransition(async () => {
      const res = await savePlanAction(locale, {
        key: plan.key,
        nameEn: v.nameEn,
        nameAr: v.nameAr,
        runs: Number(v.runs),
        clients: Number(v.clients),
        seats: Number(v.seats),
        concurrent: Number(v.concurrent),
        active: v.active,
      });
      if (res.ok) toast.success(t("saved"));
      else toast.error(te(res.error));
    });
  }

  const num = (id: string, label: string, key: "runs" | "clients" | "seats" | "concurrent") => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`${plan.key}-${id}`}>{label}</Label>
      <Input id={`${plan.key}-${id}`} type="number" min={1} value={v[key]} onChange={set(key)} data-testid={`plan-${plan.key}-${id}`} />
    </div>
  );

  return (
    <li className="flex flex-col gap-3 rounded-lg border p-4" data-testid={`plan-card-${plan.key}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code className="text-xs text-muted-foreground">{plan.key}</code>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={v.active} onCheckedChange={(c) => setV((p) => ({ ...p, active: c === true }))} data-testid={`plan-${plan.key}-active`} />
          {t("active")}
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${plan.key}-nameEn`}>{t("nameEn")}</Label>
          <Input id={`${plan.key}-nameEn`} value={v.nameEn} onChange={set("nameEn")} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${plan.key}-nameAr`}>{t("nameAr")}</Label>
          <Input id={`${plan.key}-nameAr`} value={v.nameAr} onChange={set("nameAr")} dir="rtl" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {num("runs", plan.trial_days ? t("runsTrial") : t("runsMonth"), "runs")}
        {num("clients", t("clients"), "clients")}
        {num("seats", t("seats"), "seats")}
        {num("concurrent", t("concurrent"), "concurrent")}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${plan.key}-price-usd`}>{t("priceUsd")}</Label>
          <Input id={`${plan.key}-price-usd`} type="number" min={0} step="0.01" dir="ltr" value={prices.usd} onChange={(e) => setPrices((p) => ({ ...p, usd: e.target.value }))} data-testid={`plan-${plan.key}-price-usd`} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${plan.key}-price-egp`}>{t("priceEgp")}</Label>
          <Input id={`${plan.key}-price-egp`} type="number" min={0} step="0.01" dir="ltr" value={prices.egp} onChange={(e) => setPrices((p) => ({ ...p, egp: e.target.value }))} data-testid={`plan-${plan.key}-price-egp`} />
        </div>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={savePrices} data-testid={`plan-prices-save-${plan.key}`}>
          {t("savePrices")}
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${plan.key}-storage`}>{t("storage")}</Label>
          <Input id={`${plan.key}-storage`} type="number" min={1} max={10000} value={storage} onChange={(e) => setStorage(e.target.value)} data-testid={`plan-${plan.key}-storage`} />
        </div>
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={saveStorage} data-testid={`plan-storage-save-${plan.key}`}>
          {t("saveStorage")}
        </Button>
      </div>
      <Button type="button" size="sm" className="self-start" disabled={pending} onClick={save} data-testid={`plan-save-${plan.key}`}>
        {t("save")}
      </Button>
    </li>
  );
}

export function PlansForm({ plans }: { plans: PlanRow[] }) {
  return (
    <ul className="flex flex-col gap-3" data-testid="plans-list">
      {plans.map((p) => (
        <PlanCard key={p.key} plan={p} />
      ))}
    </ul>
  );
}
