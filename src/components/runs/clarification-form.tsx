"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { answerRunAction } from "@/lib/runs/actions";

const textareaClass =
  "min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

// The Director's questions, answered once by an editor; the run then resumes.
export function ClarificationForm({ runId, questions }: { runId: string; questions: string[] }) {
  const t = useTranslations("runs.detail");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ""));
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await answerRunAction(locale, runId, answers);
      if (!res.ok) setError(res.error);
    });
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {questions.map((q, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <Label htmlFor={`answer-${i}`}>
            <bdi>{q}</bdi>
          </Label>
          <textarea
            id={`answer-${i}`}
            className={textareaClass}
            maxLength={2000}
            required
            value={answers[i]}
            onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === i ? e.target.value : a)))}
          />
        </div>
      ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {te(error)}
        </p>
      )}
      <Button type="submit" disabled={pending || answers.some((a) => !a.trim())} data-testid="answer-submit" className="self-start">
        {t("submitAnswers")}
      </Button>
    </form>
  );
}
