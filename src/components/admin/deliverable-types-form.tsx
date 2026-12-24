"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { Locale } from "@/i18n/routing";
import { updateDeliverableTypeAction } from "@/lib/admin/actions";
import { isManager, managerKey } from "@/lib/runs/departments";

type TypeRow = { key: string; nameEn: string; nameAr: string; coreAgents: string[]; optionalAgents: string[]; managers: string[]; active: boolean };
type Specialist = { key: string; name: string; active: boolean };

function TypeCard({ type, specialists }: { type: TypeRow; specialists: Specialist[] }) {
  const t = useTranslations("admin.deliverables");
  const ta = useTranslations("runs.agents");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [core, setCore] = useState<string[]>(type.coreAgents);
  const [optional, setOptional] = useState<string[]>(type.optionalAgents);
  const [active, setActive] = useState(type.active);
  const [pending, startTransition] = useTransition();

  // An agent is on one list at most: choosing it on one takes it off the other.
  const lists = [
    { id: "core", label: t("coreAgents"), chosen: core, set: setCore, other: setOptional },
    { id: "optional", label: t("optionalAgents"), chosen: optional, set: setOptional, other: setCore },
  ];
  function toggle(l: (typeof lists)[number], key: string, on: boolean) {
    const without = (prev: string[]) => prev.filter((k) => k !== key);
    l.set((prev) => (on ? [...without(prev), key] : without(prev)));
    if (on) l.other(without);
  }

  function save() {
    startTransition(async () => {
      const res = await updateDeliverableTypeAction(locale, type.key, core, optional, active);
      if (res.ok) toast.success(t("saved"));
      else toast.error(te(res.error));
    });
  }

  return (
    <li data-testid={`deliverable-row-${type.key}`} className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col">
          <span className="font-medium">{locale === "ar" ? type.nameAr : type.nameEn}</span>
          <code className="text-xs text-muted-foreground">{type.key}</code>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={active} onCheckedChange={(v) => setActive(v === true)} data-testid={`deliverable-active-${type.key}`} />
          {t("active")}
        </label>
      </div>
      {type.managers.length > 0 && (
        <p className="text-sm" data-testid={`deliverable-managers-${type.key}`}>
          <span className="font-medium">{t("ledBy")}:</span> {type.managers.filter(isManager).map((m) => ta(managerKey(m))).join(", ")}
        </p>
      )}
      {lists.map((l) => (
        <fieldset key={l.id} className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{l.label}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {specialists.map((s) => (
              <label key={s.key} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={l.chosen.includes(s.key)}
                  onCheckedChange={(v) => toggle(l, s.key, v === true)}
                  data-testid={`${l.id}-${type.key}-${s.key}`}
                />
                {s.name}
                {!s.active && <span className="text-xs text-muted-foreground">({t("inactive")})</span>}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <Button type="button" size="sm" className="self-start" disabled={pending} onClick={save} data-testid={`deliverable-save-${type.key}`}>
        {t("save")}
      </Button>
    </li>
  );
}

export function DeliverableTypesForm({ types, specialists }: { types: TypeRow[]; specialists: Specialist[] }) {
  return (
    <ul className="flex flex-col gap-3" data-testid="deliverable-types">
      {types.map((d) => (
        <TypeCard key={d.key} type={d} specialists={specialists} />
      ))}
    </ul>
  );
}
