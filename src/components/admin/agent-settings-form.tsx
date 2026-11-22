"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { updateAgentAction } from "@/lib/admin/actions";
import { agentSettingsSchema, type AgentSettings } from "@/lib/admin/validate";

export function AgentSettingsForm({
  agentKey,
  isSpecialist,
  initial,
}: {
  agentKey: string;
  isSpecialist: boolean;
  initial: AgentSettings;
}) {
  const t = useTranslations("admin");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [model, setModel] = useState(initial.model);
  const [maxTokens, setMaxTokens] = useState(String(initial.maxTokens));
  const [temperature, setTemperature] = useState(String(initial.temperature));
  const [active, setActive] = useState(initial.active);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = agentSettingsSchema.safeParse({
      model: model.trim(),
      maxTokens: Number(maxTokens),
      temperature: Number(temperature),
      active,
    });
    if (!parsed.success) return setError(te("invalid_input"));
    start(async () => {
      const r = await updateAgentAction(locale, agentKey, parsed.data);
      if (r.ok) toast.success(t("settings.saved"));
      else setError(te(r.error));
    });
  }

  return (
    <form
      data-testid="agent-settings"
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-xl border p-4"
    >
      <h2 className="text-lg font-semibold">{t("settings.title")}</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5 sm:col-span-3">
          <Label htmlFor="agentModel">{t("settings.model")}</Label>
          <Input
            id="agentModel"
            dir="ltr"
            value={model}
            onChange={(e) => setModel(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">{t("settings.modelHint")}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="agentMaxTokens">{t("settings.maxTokens")}</Label>
          <Input
            id="agentMaxTokens"
            inputMode="numeric"
            value={maxTokens}
            onChange={(e) => setMaxTokens(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="agentTemperature">{t("settings.temperature")}</Label>
          <Input
            id="agentTemperature"
            inputMode="decimal"
            value={temperature}
            onChange={(e) => setTemperature(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 self-end text-sm">
          <input
            id="agentActive"
            type="checkbox"
            checked={active}
            disabled={!isSpecialist}
            onChange={(e) => setActive(e.target.checked)}
          />
          {t("settings.active")}
          {!isSpecialist && (
            <span className="text-xs text-muted-foreground">({t("settings.alwaysOn")})</span>
          )}
        </label>
      </div>
      {error && (
        <p role="alert" data-testid="agent-settings-error" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div>
        <Button type="submit" data-testid="agent-settings-save" disabled={pending}>
          {t("settings.save")}
        </Button>
      </div>
    </form>
  );
}
