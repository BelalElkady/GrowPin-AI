"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { testAgentAction, type TestOutcome } from "@/lib/admin/actions";

const selectClass =
  "h-8 w-full rounded-xl border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

// The readable part of a validated result: narrative, QA summary, planner objective or first fact.
function headline(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object") return null;
  const p = parsed as Record<string, unknown>;
  for (const k of ["narrative", "summary", "objective"]) if (typeof p[k] === "string") return p[k] as string;
  if (Array.isArray(p.facts))
    return (p.facts as { text?: string }[]).map((f) => f.text ?? "").join("\n");
  return null;
}

export function TestPanel({
  agentKey,
  versions,
  activeVersion,
}: {
  agentKey: string;
  versions: number[];
  activeVersion: number | null;
}) {
  const t = useTranslations("admin.test");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [version, setVersion] = useState(String(activeVersion ?? versions[0] ?? 1));
  const [language, setLanguage] = useState<"en" | "ar">(locale === "ar" ? "ar" : "en");
  const [result, setResult] = useState<TestOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function run() {
    setError(null);
    setResult(null);
    start(async () => {
      const r = await testAgentAction(locale, agentKey, Number(version), language);
      if (r.ok) setResult(r.data);
      else setError(te(r.error));
    });
  }

  const head = result ? headline(result.parsed) : null;
  return (
    <section data-testid="test-panel" className="flex flex-col gap-3 rounded-xl border p-4">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="text-sm text-muted-foreground">{t("hint")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="testVersion">{t("version")}</Label>
          <select
            id="testVersion"
            className={selectClass}
            value={version}
            onChange={(e) => setVersion(e.target.value)}
          >
            {versions.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="testLanguage">{t("language")}</Label>
          <select
            id="testLanguage"
            className={selectClass}
            value={language}
            onChange={(e) => setLanguage(e.target.value === "ar" ? "ar" : "en")}
          >
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </div>
      </div>
      <div>
        <Button type="button" data-testid="test-run" disabled={pending} onClick={run}>
          {pending ? t("running") : t("run")}
        </Button>
      </div>
      {error && (
        <p role="alert" data-testid="test-error" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {result && (
        <div data-testid="test-result" className="flex flex-col gap-3 rounded-lg border p-3 text-sm">
          <p data-testid="test-outcome" className={result.outcome === "ok" ? "font-medium" : "font-medium text-destructive"}>
            {t("outcome")}: {result.outcome === "ok" ? t("ok") : t(`errors.${result.outcome}`)}
          </p>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-foreground">{t("model")}</dt>
              <dd dir="ltr" className="text-start">{result.model}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("tokens")}</dt>
              <dd data-testid="test-tokens">
                {result.usage ? `${result.usage.tokensIn} / ${result.usage.tokensOut}` : "-"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("cost")}</dt>
              <dd data-testid="test-cost">
                {result.usage?.costUsd != null ? result.usage.costUsd.toFixed(4) : t("costUnknown")}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{t("latency")}</dt>
              <dd>{(result.latencyMs / 1000).toFixed(1)} s</dd>
            </div>
          </dl>
          {head && (
            <div>
              <h3 className="text-xs text-muted-foreground">{t("text")}</h3>
              <p data-testid="test-text" dir="auto" className="whitespace-pre-wrap">{head}</p>
            </div>
          )}
          {result.issues.length > 0 && (
            <div>
              <h3 className="text-xs text-muted-foreground">{t("issues")}</h3>
              <ul className="list-disc ps-5" dir="ltr">
                {result.issues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            </div>
          )}
          {result.parsed != null && (
            <details>
              <summary className="cursor-pointer text-muted-foreground">{t("json")}</summary>
              <pre dir="ltr" className="mt-2 max-h-96 overflow-auto rounded-md bg-muted p-3 text-xs">
                {JSON.stringify(result.parsed, null, 2)}
              </pre>
            </details>
          )}
          {result.outcome === "invalid_output" && result.text && (
            <details>
              <summary className="cursor-pointer text-muted-foreground">{t("raw")}</summary>
              <pre dir="auto" className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap rounded-md bg-muted p-3 text-xs">
                {result.text}
              </pre>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
