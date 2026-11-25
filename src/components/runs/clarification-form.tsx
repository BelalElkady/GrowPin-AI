"use client";

import { MessageCircleQuestionIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { answerRunAction } from "@/lib/runs/actions";
import { cn } from "@/lib/utils";

const textareaClass =
  "field-sizing-content min-h-24 max-h-72 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-base leading-relaxed outline-none placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm";

// The Director's questions, answered once by an editor; the run then resumes. Every answer is needed,
// so a question the person cannot answer has a shortcut that says so in plain words.
export function ClarificationForm({ runId, questions }: { runId: string; questions: string[] }) {
  const t = useTranslations("runs.detail");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [answers, setAnswers] = useState<string[]>(() => questions.map(() => ""));
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const unknownText = t("dontKnowText");
  const done = answers.filter((a) => a.trim()).length;
  const total = questions.length;
  const complete = done === total;

  function setAnswer(i: number, v: string) {
    setAnswers((prev) => prev.map((a, j) => (j === i ? v : a)));
  }

  function submit() {
    if (!complete || pending) return;
    setError(null);
    startTransition(async () => {
      const res = await answerRunAction(locale, runId, answers);
      if (!res.ok) setError(res.error);
    });
  }

  return (
    <form
      className="flex flex-col gap-4"
      data-testid="answer-form"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
        <MessageCircleQuestionIcon className="mt-0.5 size-5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold">{t("answersIntroTitle")}</p>
          <p className="text-sm leading-relaxed text-muted-foreground">{t("answersIntro")}</p>
        </div>
      </div>

      <div className="flex items-center gap-3" data-testid="answer-progress" aria-live="polite">
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
        >
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${(done / total) * 100}%` }} />
        </div>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{t("answerProgress", { done, total })}</span>
      </div>

      <ol className="flex flex-col gap-4">
        {questions.map((q, i) => {
          const isUnknown = answers[i] === unknownText;
          return (
            <li key={i} className="flex gap-3 rounded-xl border bg-card p-4">
              <span
                aria-hidden
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full border text-xs font-bold",
                  answers[i].trim() ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground",
                )}
                dir="ltr"
              >
                {i + 1}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                <label htmlFor={`answer-${i}`} className="text-base font-medium leading-snug" dir="auto">
                  {q}
                </label>
                <textarea
                  id={`answer-${i}`}
                  className={textareaClass}
                  dir="auto"
                  maxLength={2000}
                  placeholder={t("answerPlaceholder")}
                  value={answers[i]}
                  onChange={(e) => setAnswer(i, e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") submit();
                  }}
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    data-testid={`answer-unknown-${i}`}
                    aria-pressed={isUnknown}
                    onClick={() => setAnswer(i, isUnknown ? "" : unknownText)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:bg-muted",
                      isUnknown && "border-foreground bg-muted",
                    )}
                  >
                    {t("dontKnow")}
                  </button>
                  {isUnknown && <span className="text-xs text-muted-foreground">{t("dontKnowNote")}</span>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {te(error)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="lg" disabled={pending || !complete} data-testid="answer-submit">
          {pending ? t("sending") : t("submitAnswers")}
        </Button>
        {!complete && <span className="text-xs text-muted-foreground">{t("answerAll")}</span>}
      </div>
    </form>
  );
}
