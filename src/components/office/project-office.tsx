"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { AutoRefresh } from "@/components/runs/auto-refresh";
import { Link, useRouter } from "@/i18n/navigation";
import { officeOf } from "@/lib/runs/office";
import type { OfficeRunView } from "@/lib/runs/queries";
import { OfficeSwitch, useOfficeOpen } from "./office-switch";
import { OfficeView } from "./office-view";

// The project's team in its office: on a break while nothing runs, at work when a deliverable does.
export function ProjectOffice({ agencyId, team, run }: { agencyId: string; team: string[] | null; run: OfficeRunView | null }) {
  const t = useTranslations("office");
  const locale = useLocale();
  const router = useRouter();
  const { able, open, setOpen } = useOfficeOpen();
  const [person, setPerson] = useState<string | null>(null);
  const office = useMemo(() => officeOf(run, team), [run, team]);
  if (!able) return null;
  const href = run && `/app/${agencyId}/runs/${run.id}`;
  return (
    <section className="flex flex-col gap-4" data-testid="project-office">
      <AutoRefresh active={open && run !== null} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">{t("title")}</h2>
          <p className="text-sm text-muted-foreground">
            {run ? t("workingOn", { name: locale === "ar" ? run.typeName.ar : run.typeName.en }) : t("intro")}
            {href && (
              <>
                {" "}
                <Link href={href} className="font-medium text-foreground underline underline-offset-4" data-testid="office-open-run">
                  {t("openRun")}
                </Link>
              </>
            )}
          </p>
        </div>
        <OfficeSwitch open={open} onChange={setOpen} close={t("close")} />
      </div>
      {open && (
        <OfficeView
          office={office}
          selected={person}
          onPick={(id) => {
            setPerson(id);
            // The details of what someone is doing are on the run's page.
            if (href && office.people.find((p) => p.id === id)?.node) router.push(href);
          }}
          onFail={() => setOpen(false)}
          slowHint={t("slowProject")}
        />
      )}
    </section>
  );
}
