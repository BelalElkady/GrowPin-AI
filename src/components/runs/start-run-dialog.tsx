"use client";

import {
  CalendarDaysIcon,
  CheckCircle2Icon,
  FileTextIcon,
  HandshakeIcon,
  MegaphoneIcon,
  MessagesSquareIcon,
  PenLineIcon,
  RocketIcon,
  TargetIcon,
  TrendingUpIcon,
  type LucideIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { ProfileFieldRow } from "@/components/knowledge/profile-form";
import { useAccountSignIn } from "@/components/clients/account-sign-in";
import { CalendarQuestions } from "@/components/runs/calendar-questions";
import { RunAccounts, type RunAccountsProps, type SocialMode } from "@/components/runs/run-accounts";
import { SOCIAL_LINKS_ID, SocialLinks } from "@/components/runs/social-links";
import { completeCalendar, EMPTY_CALENDAR } from "@/lib/reports/calendar-draft";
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
import { Textarea } from "@/components/ui/textarea";
import { Link, useRouter } from "@/i18n/navigation";
import { saveClientInputsAction } from "@/lib/knowledge/actions";
import { type Draft, projectCurrency, toDraft } from "@/lib/knowledge/drafts";
import { fieldByKey } from "@/lib/knowledge/fields";
import type { KnowledgeFact } from "@/lib/knowledge/queries";
import { editedDraft, type StepProblem } from "@/lib/projects/setup";
import { missingAgents } from "@/lib/projects/team";
import { textDirection } from "@/lib/i18n/direction";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { startRunAction } from "@/lib/runs/actions";
import { CHECK_PLATFORMS } from "@/lib/runs/checks";
import { inputAnswers, inputsToAsk, linkAnswers } from "@/lib/runs/inputs";
import { playbookOf } from "@/lib/runs/playbook";
import type { DeliverableTypeDetail } from "@/lib/runs/queries";
import { calendarPlatforms, readsAccounts } from "@/lib/runs/reads-accounts";
import { RUN_LANGUAGES, SPECIALIST_KEYS } from "@/lib/runs/validate";

// Each deliverable gets its own icon and one of the chart colours, so the choice reads at a glance.
// A type added later by an admin falls back to a plain document look.
const TYPE_LOOK: Record<string, { icon: LucideIcon; tone: string }> = {
  lead_gen_90: { icon: TargetIcon, tone: "bg-chart-1/15 text-chart-1" },
  go_to_market: { icon: RocketIcon, tone: "bg-chart-2/15 text-chart-2" },
  paid_ads: { icon: MegaphoneIcon, tone: "bg-chart-4/15 text-chart-4" },
  content_calendar: { icon: CalendarDaysIcon, tone: "bg-chart-6/15 text-chart-6" },
  sales_plan: { icon: TrendingUpIcon, tone: "bg-chart-3/15 text-chart-3" },
  sales_enablement: { icon: MessagesSquareIcon, tone: "bg-chart-1/15 text-chart-1" },
  business_development: { icon: HandshakeIcon, tone: "bg-chart-2/15 text-chart-2" },
  custom: { icon: PenLineIcon, tone: "bg-chart-5/15 text-chart-5" },
};
const FALLBACK_LOOK = { icon: FileTextIcon, tone: "bg-chart-3/15 text-chart-3" };


const NO_SOURCES = { documents: [], dataFiles: [], snapshots: [] };

export function StartRunDialog({
  agencyId,
  clientId,
  types,
  facts,
  team,
  specialists,
  accounts,
  canConnect,
  access,
}: RunAccountsProps & {
  types: DeliverableTypeDetail[];
  // The project's profile: what it lacks for the chosen deliverable is asked here.
  facts: KnowledgeFact[];
  // The project's team; null is every agent. `specialists` are the agents switched on.
  team: string[] | null;
  specialists: string[];
}) {
  const t = useTranslations("runs.start");
  const ta = useTranslations("runs.agents");
  const tl = useTranslations("runs.languages");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const signInError = useAccountSignIn(clientId);
  const [open, setOpen] = useState(false);
  const [typeKey, setTypeKey] = useState(types.find((d) => missingAgents(d, team, specialists).length === 0)?.key ?? "");
  const [language, setLanguage] = useState<(typeof RUN_LANGUAGES)[number]>(locale === "ar" ? "ar" : "en");
  const [brief, setBrief] = useState("");
  const [requested, setRequested] = useState<Set<string>>(new Set());
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const [calendar, setCalendar] = useState(EMPTY_CALENDAR);
  const isCalendar = typeKey === "content_calendar";
  const answers = isCalendar ? completeCalendar(calendar) : null;
  // The content specialist always runs for a calendar, so it is not an extra to ask for.
  const extras = SPECIALIST_KEYS.filter((k) => specialists.includes(k) && (!team || team.includes(k)) && !(isCalendar && k === "content_social"));
  const [edits, setEdits] = useState<Record<string, Draft>>({});
  const [problems, setProblems] = useState<Record<string, StepProblem>>({});
  const [refused, setRefused] = useState<Record<string, ErrorCode>>({});
  const currency = edits.currency?.text || projectCurrency(facts);
  const questions = inputsToAsk(types.find((d) => d.key === typeKey)?.requiredInputs ?? [], facts).map((q) => ({
    ...q,
    draft: edits[q.key] ?? toDraft(fieldByKey(q.key)!, q.fact, currency),
  }));
  // Said before the run starts: it follows from how the project sells, answered here or in the profile.
  const playbook = playbookOf(typeKey, edits.business_model?.text || facts.find((f) => f.field === "business_model")?.value);
  // The client's social accounts this work starts from, asked about before it does.
  const chosen = types.find((d) => d.key === typeKey);
  const reads = chosen && !isCalendar ? readsAccounts(chosen, [...requested], team, specialists) : "no";
  const platforms = isCalendar ? calendarPlatforms(calendar.channel) : reads === "no" ? [] : CHECK_PLATFORMS;
  // Links to the client's social pages, given instead of connecting: the only way for a channel GrowPin cannot read.
  const [socialMode, setSocialMode] = useState<SocialMode>("connect");
  const linksFact = facts.find((f) => f.field === "social_profiles");
  const linksDraft = edits.social_profiles ?? toDraft(fieldByKey("social_profiles")!, linksFact);
  const unreadable = isCalendar && platforms.length === 0 && !!calendar.channel && calendar.channel !== "blog";
  const connected = accounts.filter((a) => (platforms as readonly string[]).includes(a.platform));
  const allRead = connected.length > 0 && connected.every((a) => a.status === "connected");
  const byLinks = unreadable || (platforms.length > 0 && !allRead && (socialMode === "links" || !canConnect || access !== "open"));
  const links = {
    draft: linksDraft,
    error: problems.social_profiles ? { text: t("inputs.invalid") } : refused.social_profiles,
    pending,
    onChange: (d: Draft) => answer("social_profiles", d),
  };
  const accountsQuestion = platforms.length > 0 && (
    <RunAccounts
      agencyId={agencyId}
      clientId={clientId}
      accounts={accounts}
      canConnect={canConnect}
      access={access}
      platforms={[...platforms]}
      maybe={reads === "maybe"}
      error={signInError}
      links={links}
      mode={socialMode}
      onMode={setSocialMode}
    />
  );
  const list = new Intl.ListFormat(locale, { type: "conjunction" });
  const lacking = types.map((d) => missingAgents(d, team, specialists));

  function toggle(key: string, on: boolean) {
    setRequested((prev) => {
      const n = new Set(prev);
      if (on) n.add(key);
      else n.delete(key);
      return n;
    });
  }

  function answer(key: string, draft: Draft) {
    setEdits((e) => {
      const next = { ...e, [key]: editedDraft(draft) };
      // An amount already typed follows the currency chosen after it.
      if (key === "currency" && next.budget && draft.text) next.budget = { ...next.budget, currency: draft.text };
      return next;
    });
    const without = <T,>(o: Record<string, T>) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
    setProblems(without);
    setRefused(without);
  }

  function submit() {
    setError(null);
    setRefused({});
    const asked = inputAnswers(questions);
    const given = byLinks ? linkAnswers(linksFact, linksDraft) : { changes: [], problems: {} };
    const changes = [...asked.changes, ...given.changes];
    const found = { ...asked.problems, ...given.problems };
    setProblems(found);
    const first = questions.find((q) => found[q.key]);
    if (first) {
      document.getElementById(`run-input-${first.key}`)?.focus();
      return;
    }
    if (Object.keys(given.problems).length > 0) {
      document.getElementById(SOCIAL_LINKS_ID)?.focus();
      return;
    }
    startTransition(async () => {
      if (changes.length > 0) {
        // The answers belong to the project, so they are kept even when the run cannot start.
        const saved = await saveClientInputsAction(locale, clientId, { details: null, facts: changes });
        if (!saved.ok) return setError(saved.error);
        if (Object.keys(saved.data.errors).length > 0) return setRefused(saved.data.errors);
      }
      const res = await startRunAction(locale, clientId, {
        typeKey,
        language,
        brief,
        requested: [...requested].filter((k) => (extras as readonly string[]).includes(k)),
        ...(answers ? { calendar: answers } : {}),
      });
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
      <DialogContent data-testid="run-dialog" className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">{t("typeLegend")}</legend>
            <div data-testid="run-type" className="grid gap-2 sm:grid-cols-2">
              {types.map((d, i) => {
                const needs = lacking[i];
                const look = TYPE_LOOK[d.key] ?? FALLBACK_LOOK;
                const Icon = look.icon;
                const hintKey = `typeHint.${d.key}`;
                return (
                  <label
                    key={d.key}
                    data-testid={`run-type-option-${d.key}`}
                    className="group/type relative flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-3 transition-[border-color,box-shadow,background-color] duration-200 ease-out-expo hover:border-foreground/25 has-checked:border-primary has-checked:bg-primary/8 has-checked:shadow-glow has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-60 has-disabled:hover:border-border"
                  >
                    <input
                      type="radio"
                      name="runType"
                      value={d.key}
                      checked={typeKey === d.key}
                      disabled={needs.length > 0}
                      onChange={() => setTypeKey(d.key)}
                      className="peer sr-only"
                    />
                    <span aria-hidden className={`grid size-10 shrink-0 place-items-center rounded-full ${look.tone}`}>
                      <Icon className="size-5" />
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="pe-4 text-sm font-semibold leading-snug">{locale === "ar" ? d.nameAr : d.nameEn}</span>
                      {needs.length > 0 ? (
                        <span className="text-xs leading-snug text-muted-foreground" data-testid={`run-type-needs-${d.key}`}>
                          {t("typeNeeds", { agents: list.format(needs.map((k) => ta(k as (typeof SPECIALIST_KEYS)[number]))) })}
                        </span>
                      ) : (
                        t.has(hintKey) && <span className="text-xs leading-snug text-muted-foreground">{t(hintKey)}</span>
                      )}
                    </span>
                    <CheckCircle2Icon
                      aria-hidden
                      className="absolute top-2.5 end-2.5 size-4 text-chart-1 opacity-0 transition-opacity peer-checked:opacity-100"
                    />
                  </label>
                );
              })}
            </div>
            {lacking.some((n) => n.length > 0) && (
              <Link
                href={`/app/${agencyId}/projects/${clientId}#project-team`}
                onClick={() => setOpen(false)}
                className="self-start text-sm font-medium underline underline-offset-4"
              >
                {t("typeNeedsLink")}
              </Link>
            )}
          </fieldset>
          {questions.length > 0 && (
            <section className="flex flex-col gap-4 rounded-xl border bg-muted/40 p-4" data-testid="run-inputs">
              <div className="flex flex-col gap-1">
                <h3 className="text-sm font-semibold">{t("inputs.title")}</h3>
                <p className="text-xs text-muted-foreground">{t("inputs.hint")}</p>
              </div>
              {questions.map((q) => {
                const problem = problems[q.key];
                return (
                  <ProfileFieldRow
                    key={q.key}
                    guided
                    idPrefix="run-input"
                    field={fieldByKey(q.key)!}
                    fact={q.fact}
                    draft={q.draft}
                    sources={NO_SOURCES}
                    error={problem ? { text: t(`inputs.${problem === "required" && fieldByKey(q.key)!.required ? "choose" : problem}`) } : refused[q.key]}
                    pending={pending}
                    onChange={(d) => answer(q.key, d)}
                  />
                );
              })}
            </section>
          )}
          {playbook && (
            <p className="text-sm text-muted-foreground" data-testid="run-playbook">
              {t(`playbook.${playbook}`)}
            </p>
          )}
          {!isCalendar && accountsQuestion}
          {isCalendar && (
            <CalendarQuestions
              draft={calendar}
              onChange={setCalendar}
              account={
                platforms.length > 0 ? (
                  accountsQuestion
                ) : unreadable ? (
                  <section className="flex flex-col gap-2 rounded-xl border bg-muted/40 p-4 text-sm">
                    <p className="text-xs text-muted-foreground" data-testid="run-accounts-unsupported">
                      {t("accountsUnsupported")}
                    </p>
                    <SocialLinks {...links} />
                  </section>
                ) : null
              }
            />
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="runLanguage">{isCalendar ? t("reportLanguage") : t("language")}</Label>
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
            <Textarea
              id="runBrief"
              className="min-h-28"
              maxLength={8000}
              dir={textDirection(brief)}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
              placeholder={t("briefHint")}
            />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t("requested")}</legend>
            <p className="text-xs text-muted-foreground">{isCalendar ? t("requestedCalendarHint") : t("requestedHint")}</p>
            <div className="grid grid-cols-2 gap-2">
              {extras.map((k) => (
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
          <Button type="button" onClick={submit} disabled={pending || !typeKey || (isCalendar && !answers)} data-testid="run-start-submit">
            {pending ? t("starting") : t("submit")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
