"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { savePromptAction } from "@/lib/admin/actions";

export function PromptEditor({
  agentKey,
  initialBody,
}: {
  agentKey: string;
  initialBody: string;
}) {
  const t = useTranslations("admin");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [body, setBody] = useState(initialBody);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function save(activate: boolean) {
    setError(null);
    if (body.trim() === "") return setError(te("invalid_input"));
    start(async () => {
      const r = await savePromptAction(locale, agentKey, {
        body,
        note: note.trim() || null,
        activate,
      });
      if (r.ok) {
        toast.success(t("prompt.saved", { version: r.data.version }));
        setNote("");
      } else setError(te(r.error));
    });
  }

  return (
    <section data-testid="prompt-editor" className="flex flex-col gap-3 rounded-xl border p-4">
      <h2 className="text-lg font-semibold">{t("prompt.title")}</h2>
      <p className="text-sm text-muted-foreground">{t("prompt.hint")}</p>
      <textarea
        id="promptBody"
        data-testid="prompt-body"
        dir="auto"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className="min-h-80 w-full rounded-lg border border-input bg-transparent p-3 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="promptNote">{t("prompt.note")}</Label>
        <Input
          id="promptNote"
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" data-testid="prompt-error" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          data-testid="prompt-save"
          disabled={pending}
          onClick={() => save(false)}
        >
          {t("prompt.saveNew")}
        </Button>
        <Button
          type="button"
          data-testid="prompt-save-activate"
          disabled={pending}
          onClick={() => save(true)}
        >
          {t("prompt.saveActivate")}
        </Button>
      </div>
    </section>
  );
}
