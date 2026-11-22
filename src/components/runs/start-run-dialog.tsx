"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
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
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { startRunAction } from "@/lib/runs/actions";
import type { DeliverableTypeOption } from "@/lib/runs/queries";
import { RUN_LANGUAGES, SPECIALIST_KEYS } from "@/lib/runs/validate";

const textareaClass =
  "min-h-28 w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

export function StartRunDialog({
  agencyId,
  clientId,
  types,
}: {
  agencyId: string;
  clientId: string;
  types: DeliverableTypeOption[];
}) {
  const t = useTranslations("runs.start");
  const ta = useTranslations("runs.agents");
  const tl = useTranslations("runs.languages");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typeKey, setTypeKey] = useState(types[0]?.key ?? "");
  const [language, setLanguage] = useState<(typeof RUN_LANGUAGES)[number]>(locale === "ar" ? "ar" : "en");
  const [brief, setBrief] = useState("");
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle(key: string, on: boolean) {
    setRequested((prev) => {
      const n = new Set(prev);
      if (on) n.add(key);
      else n.delete(key);
      return n;
    });
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await startRunAction(locale, clientId, { typeKey, language, brief, requested: [...requested] });
      if (res.ok) {
        setOpen(false);
        router.push(`/app/${agencyId}/runs/${res.data.runId}`);
      } else setError(res.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" data-testid="run-open">
          {t("open")}
        </Button>
      </DialogTrigger>
      <DialogContent data-testid="run-dialog" className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="runType">{t("type")}</Label>
            <Select value={typeKey} onValueChange={setTypeKey}>
              <SelectTrigger id="runType" data-testid="run-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {types.map((d) => (
                  <SelectItem key={d.key} value={d.key} data-testid={`run-type-option-${d.key}`}>
                    {locale === "ar" ? d.nameAr : d.nameEn}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="runLanguage">{t("language")}</Label>
            <Select value={language} onValueChange={(v) => setLanguage(v as (typeof RUN_LANGUAGES)[number])}>
              <SelectTrigger id="runLanguage" data-testid="run-language" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RUN_LANGUAGES.map((l) => (
                  <SelectItem key={l} value={l} data-testid={`run-language-option-${l}`}>
                    {tl(l)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="runBrief">{t("brief")}</Label>
            <textarea
              id="runBrief"
              className={textareaClass}
              maxLength={8000}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder={t("briefHint")}
            />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t("requested")}</legend>
            <p className="text-xs text-muted-foreground">{t("requestedHint")}</p>
            <div className="grid grid-cols-2 gap-2">
              {SPECIALIST_KEYS.map((k) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={requested.has(k)}
                    onCheckedChange={(v) => toggle(k, v === true)}
                    data-testid={`run-requested-${k}`}
                  />
                  {ta(k)}
                </label>
              ))}
            </div>
          </fieldset>
          {error && (
            <p role="alert" className="text-sm text-destructive" data-testid="run-start-error">
              {te(error)}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button type="button" onClick={submit} disabled={pending || !typeKey} data-testid="run-start-submit">
            {pending ? t("starting") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
