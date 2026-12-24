"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Link, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { finishSetupAction, saveSetupStepAction } from "@/lib/projects/actions";
import { nextStep, previousStep, setupHref, type SetupStep } from "@/lib/projects/setup";

// Back is a link and leaves unsaved answers behind; the button on the other side moves on. What
// stops it is said here and not in a toast, which would cover the button.
export function SetupNav({
  back,
  label,
  pending,
  disabled = false,
  error,
  onNext,
}: {
  back?: string;
  label: string;
  pending: boolean;
  disabled?: boolean;
  error?: string | null;
  // Without it the button submits the form it stands in.
  onNext?: () => void;
}) {
  const t = useTranslations("projects.setup");
  return (
    <div className="sticky bottom-4 z-20 flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-lift">
      {error && (
        <p role="alert" data-testid="setup-error" className="px-1 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        {back ? (
          <Button variant="ghost" asChild data-testid="setup-back">
            <Link href={back}>{t("back")}</Link>
          </Button>
        ) : (
          <span />
        )}
        <Button type={onNext ? "button" : "submit"} onClick={onNext} disabled={pending || disabled} data-testid="setup-next">
          {label}
        </Button>
      </div>
    </div>
  );
}

// Moves on from a step whose parts save themselves (uploads, website reading).
export function SetupContinue({ agencyId, clientId, step }: { agencyId: string; clientId: string; step: SetupStep }) {
  const t = useTranslations("projects.setup");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const go = () =>
    startTransition(async () => {
      const res = await saveSetupStepAction(locale, clientId, step, { details: null, facts: [] });
      if (res.ok) router.push(setupHref(agencyId, clientId, nextStep(step)!));
      else setError(te(res.error));
    });
  return <SetupNav back={setupHref(agencyId, clientId, previousStep(step)!)} label={t("continue")} pending={pending} error={error} onNext={go} />;
}

export function SetupFinish({ agencyId, clientId, ready }: { agencyId: string; clientId: string; ready: boolean }) {
  const t = useTranslations("projects.setup");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const finish = () =>
    startTransition(async () => {
      const res = await finishSetupAction(locale, clientId);
      if (res.ok) router.push(`/app/${agencyId}/projects/${clientId}`);
      else setError(te(res.error));
    });
  return <SetupNav back={setupHref(agencyId, clientId, previousStep("review")!)} label={t("finish")} pending={pending} disabled={!ready} error={error} onNext={finish} />;
}
