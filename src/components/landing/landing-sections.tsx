import {
  ArrowRightIcon,
  ChartNoAxesCombinedIcon,
  CheckIcon,
  CompassIcon,
  FileCheck2Icon,
  FileTextIcon,
  FolderOpenIcon,
  HandshakeIcon,
  LanguagesIcon,
  Link2Icon,
  MegaphoneIcon,
  PaletteIcon,
  PenLineIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { RisingArrows, SolidMark } from "@/components/brand/growpin-graphics";
import { GrowPinLogo } from "@/components/brand/growpin-logo";
import { WORDMARK } from "@/components/brand/growpin-shapes";
import { OriginTag } from "@/components/reports/origin-tag";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

const wrap = "mx-auto w-full max-w-[80rem] px-5 md:px-8";
const h2 = "text-4xl leading-[1.02] font-bold text-balance ltr:tracking-tight rtl:leading-[1.25] md:text-5xl lg:text-6xl";

// The same beside something else, where there is half the width.
const h2Half = "text-4xl leading-[1.04] font-bold text-balance ltr:tracking-tight rtl:leading-[1.25] md:text-5xl";

// The small label above a section's title: a short line, then the section's name from the menu.
function Label({ children }: { children: React.ReactNode }) {
  return (
    <p className="eyebrow flex items-center gap-2.5">
      <span aria-hidden className="h-px w-6 bg-current" />
      {children}
    </p>
  );
}

// Four plain facts under the hero. A rule above each, no icons in boxes.
export function FactsStrip() {
  const t = useTranslations("landing.facts");
  const items = [
    { icon: LanguagesIcon, k: "arabic" },
    { icon: ShieldCheckIcon, k: "origin" },
    { icon: PaletteIcon, k: "brand" },
    { icon: Link2Icon, k: "share" },
  ] as const;
  return (
    <section className="border-y bg-card/40" data-testid="landing-facts">
      <ul className={`${wrap} grid sm:grid-cols-2 lg:grid-cols-4`}>
        {items.map(({ icon: Icon, k }) => (
          <li key={k} className="flex flex-col gap-2 border-border py-8 not-first:border-t sm:px-6 sm:even:border-s sm:nth-2:border-t-0 lg:border-t-0 lg:not-first:border-s lg:first:ps-0">
            <Icon className="size-5 text-chart-1" aria-hidden />
            <h3 className="text-lg font-semibold">{t(`${k}.title`)}</h3>
            <p className="max-w-[34ch] text-sm leading-relaxed text-muted-foreground">{t(`${k}.body`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

// The whole job as one short line: a dashed line through five stops, no arrows between them. The
// last stop is filled in as the destination. Vertical on a phone, horizontal on a wide screen.
function WorkflowStrip() {
  const t = useTranslations("landing.workflow");
  const ta = useTranslations("runs.agents");
  const stops = [
    { k: "facts", icon: FolderOpenIcon },
    { k: "plan", icon: CompassIcon },
    { k: "write", icon: UsersIcon },
    { k: "review", icon: ShieldCheckIcon },
    { k: "report", icon: FileCheck2Icon },
  ] as const;
  const lanes = ["strategy", "paid_media", "content_social", "crm_automation"] as const;
  return (
    <div className="mt-12 rounded-2xl border bg-card p-6 shadow-card sm:p-8" data-testid="landing-workflow">
      <ol className="relative grid gap-8 lg:grid-cols-5">
        <span aria-hidden className="absolute inset-y-6 start-[calc(1.5rem-1px)] border-s-2 border-dashed border-border lg:hidden" />
        <span aria-hidden className="absolute inset-x-[10%] top-6 hidden border-t-2 border-dashed border-border lg:block" />
        {stops.map(({ k, icon: Icon }, i) => {
          const last = i === stops.length - 1;
          return (
            <li key={k} className="relative flex gap-4 lg:flex-col lg:items-center lg:text-center" data-testid="landing-workflow-step">
              <span
                aria-hidden
                className={`relative z-10 grid size-12 shrink-0 place-items-center rounded-full border-2 border-primary ${last ? "bg-primary text-primary-foreground" : "bg-card text-chart-1"}`}
              >
                <Icon className="size-5" />
              </span>
              <div className="flex flex-col gap-1.5">
                <h3 className="font-bold">{t(`${k}.title`)}</h3>
                <p className="max-w-[26ch] text-sm leading-relaxed text-muted-foreground">{t(`${k}.body`)}</p>
                {k === "write" && (
                  <ul className="mt-1 flex flex-wrap gap-1.5 lg:justify-center" aria-hidden>
                    {lanes.map((a) => (
                      <li key={a} className="rounded-md border px-1.5 py-0.5 font-mono rtl:font-sans text-[10px]">
                        {ta(a)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// The one real sequence on the page, so the steps are numbered.
export function HowItWorks() {
  const t = useTranslations("landing.how");
  const tn = useTranslations("landing.nav");
  return (
    <section id="how" className={`${wrap} scroll-mt-20 py-20 md:py-28`} data-testid="landing-how">
      <div className="flex items-end justify-between gap-8">
        <div className="flex flex-col gap-5">
          <Label>{tn("how")}</Label>
          <h2 className={`${h2} max-w-3xl`}>{t("title")}</h2>
        </div>
        <RisingArrows className="hidden w-20 shrink-0 text-foreground sm:block dark:text-primary" />
      </div>
      <WorkflowStrip />
      <ol className="mt-14 grid border-t border-foreground/60 lg:grid-cols-3">
        {(["s1", "s2", "s3"] as const).map((s, i) => (
          <li key={s} className="flex flex-col gap-3 py-7 not-first:border-t lg:px-7 lg:not-first:border-s lg:not-first:border-t-0 lg:first:ps-0">
            <span className="self-start num text-sm text-label" aria-hidden dir="ltr">{`0${i + 1}`}</span>
            <h3 className="mt-2 text-2xl font-semibold">{t(`${s}.title`)}</h3>
            <p className="max-w-[44ch] leading-relaxed text-muted-foreground">{t(`${s}.body`)}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

// The product as hubs: each is a group of the AI specialists, with two outcomes and a way in.
export function HubsSection() {
  const t = useTranslations("landing.hubs");
  const tn = useTranslations("landing.nav");
  const hubs = [
    { k: "strategy", icon: CompassIcon },
    { k: "paid", icon: MegaphoneIcon },
    { k: "content", icon: PenLineIcon },
    { k: "crm", icon: HandshakeIcon },
    { k: "analytics", icon: ChartNoAxesCombinedIcon },
    { k: "reports", icon: FileTextIcon },
  ] as const;
  return (
    <section id="hubs" className="scroll-mt-20 border-t bg-card/40 py-20 md:py-28" data-testid="landing-hubs">
      <div className={wrap}>
      <div className="grid items-end gap-6 lg:grid-cols-[1.4fr_1fr] lg:gap-14">
        <div className="flex flex-col gap-5">
          <Label>{tn("hubs")}</Label>
          <h2 className={h2}>{t("title")}</h2>
        </div>
        <p className="max-w-[52ch] text-lg leading-relaxed text-muted-foreground">{t("intro")}</p>
      </div>
      <ul className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {hubs.map(({ k, icon: Icon }) => (
          <li key={k} className="flex flex-col rounded-xl border bg-card p-6 shadow-card transition-[border-color,box-shadow] duration-300 ease-out-expo hover:border-primary/40 hover:shadow-lift" data-testid="landing-hub">
            <div className="flex items-center gap-3 pb-5">
              <Icon className="size-6 text-chart-1" aria-hidden />
              <h3 className="text-xl font-semibold">{t(`${k}.name`)}</h3>
            </div>
            <ul className="flex flex-1 flex-col gap-3 border-t py-5">
              {(t.raw(`${k}.points`) as string[]).map((p) => (
                <li key={p} className="flex gap-3 text-sm leading-relaxed">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-chart-1" aria-hidden />
                  {p}
                </li>
              ))}
            </ul>
            <div className="border-t pt-4">
              <Link
                href="/sign-up"
                className="inline-flex items-center gap-2 text-sm font-bold underline-offset-4 hover:underline"
                data-testid="landing-hub-link"
              >
                {t("cta")}
                <ArrowRightIcon className="size-4 rtl:-scale-x-100" aria-hidden />
              </Link>
            </div>
          </li>
        ))}
      </ul>
      </div>
    </section>
  );
}

// Who does the work: the Commercial Director, the team and the independent reviewer. Dark in both themes.
export function TeamSection() {
  const t = useTranslations("landing.team");
  const ta = useTranslations("runs.agents");
  const tv = useTranslations("runs.verdict");
  const tn = useTranslations("landing.nav");
  const specialists = ["strategy", "paid_media", "seo", "content_social", "crm_automation", "sales_manager", "b2b_sales", "sales_planner", "bizdev_manager", "commercial"] as const;
  const points = t.raw("points") as string[];
  return (
    <section id="team" className="dark relative isolate scroll-mt-20 border-y bg-card py-20 text-foreground md:py-28" data-testid="landing-team">
      <div aria-hidden className="absolute inset-0 -z-10 grid-paper" />
      <div className={`${wrap} grid items-center gap-12 lg:grid-cols-2`}>
        <div className="flex flex-col gap-6">
          <Label>{tn("team")}</Label>
          <h2 className={h2Half}>{t("title")}</h2>
          <p className="max-w-[56ch] text-lg leading-relaxed text-muted-foreground">{t("body")}</p>
          <ul className="flex flex-col gap-2">
            {points.map((p) => (
              <li key={p} className="flex gap-3 text-sm leading-relaxed">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-4 rounded-2xl border bg-background p-6 shadow-lift" aria-hidden>
          <div className="rounded-lg bg-primary px-4 py-3 font-heading text-lg font-bold text-primary-foreground">{t("director")}</div>
          <div className="flex flex-wrap gap-2">
            {specialists.map((s) => (
              <span key={s} className="rounded-md border bg-card px-2.5 py-1.5 text-xs font-medium">{ta(s)}</span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm">
            <span className="font-bold">{t("qa")}</span>
            <span className="text-xs text-muted-foreground">{tv("pass")} / {tv("needs_revision")} / {tv("blocked")}</span>
          </div>
        </div>
      </div>
    </section>
  );
}

// The signature: four labels on every figure, shown as the clients see them.
export function EvidenceSection() {
  const t = useTranslations("landing.evidence");
  const tn = useTranslations("landing.nav");
  const items = [
    { k: "clientData", origin: "client_data" },
    { k: "target", origin: "target" },
    { k: "estimate", origin: "assumption" },
    { k: "unknown", origin: "unknown" },
  ] as const;
  return (
    <section id="evidence" className={`${wrap} scroll-mt-20 py-20 md:py-28`} data-testid="landing-evidence">
      <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-start">
        <div className="flex flex-col gap-6">
          <Label>{tn("evidence")}</Label>
          <h2 className={h2Half}>{t("title")}</h2>
          <p className="max-w-[52ch] text-lg leading-relaxed text-muted-foreground">{t("body")}</p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {items.map((x) => (
            <li key={x.k} className="light mock-grey flex flex-col gap-3 rounded-xl border bg-background p-5 text-foreground">
              <span><OriginTag origin={x.origin} audience="client" /></span>
              <p className="text-sm leading-relaxed text-muted-foreground">{t(`${x.k}.body`)}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function MarketsSection() {
  const t = useTranslations("landing.markets");
  const tn = useTranslations("landing.nav");
  return (
    <section id="brand" className="scroll-mt-20 border-t bg-card/40 py-20 md:py-28" data-testid="landing-markets">
      <div className={`${wrap} grid gap-12 lg:grid-cols-2`}>
        <div className="flex flex-col gap-6">
          <Label>{tn("brand")}</Label>
          <h2 className={h2Half}>{t("title")}</h2>
          <p className="max-w-[52ch] text-lg leading-relaxed text-muted-foreground">{t("body")}</p>
        </div>
        <div className="flex flex-col gap-4 self-end rounded-xl border bg-card p-7 shadow-card">
          <h3 className="text-2xl font-semibold">{t("brandTitle")}</h3>
          <p className="max-w-[52ch] leading-relaxed text-muted-foreground">{t("brandBody")}</p>
          <div className="flex gap-2" aria-hidden>
            {["#1f2937", "#f5ef42", "#0e8f6f", "#ffffff"].map((c) => (
              <span key={c} className="size-8 rounded-full border" style={{ background: c }} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// The closing banner: the one place GrowPin yellow fills the page.
export function CtaBand({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations("landing.cta");
  const tn = useTranslations("landing.nav");
  return (
    <section className="border-t py-16 md:py-20">
      <div className={wrap}>
        <div
          className="relative isolate grid items-end gap-8 overflow-hidden rounded-2xl bg-primary p-8 text-primary-foreground md:p-14 lg:grid-cols-[1.4fr_1fr]"
          data-testid="landing-cta"
        >
          <SolidMark className="absolute -end-16 -top-24 -z-10 w-[36rem] opacity-[0.07]" />
          <h2 className={h2}>{t("title")}</h2>
          <div className="flex flex-col items-start gap-5">
            <p className="text-lg leading-relaxed">{t("body")}</p>
            <div className="flex flex-wrap gap-3">
              {signedIn ? (
                <Button size="lg" asChild className="rounded-full border-transparent bg-[#111] text-white hover:bg-black">
                  <Link href="/app">{tn("openApp")}</Link>
                </Button>
              ) : (
                <>
                  <Button size="lg" asChild className="rounded-full border-transparent bg-[#111] text-white hover:bg-black">
                    <Link href="/sign-up">
                      {t("start")}
                      <ArrowRightIcon className="rtl:-scale-x-100" aria-hidden />
                    </Link>
                  </Button>
                  <Button size="lg" variant="outline" asChild className="rounded-full border-[#111] bg-transparent text-[#111] hover:bg-black/10 hover:text-[#111] dark:border-[#111] dark:bg-transparent dark:hover:bg-black/10">
                    <Link href="/sign-in">{t("signIn")}</Link>
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// Dark in both themes, ending in the name drawn as wide as the page.
export function LandingFooter() {
  const t = useTranslations("landing.footer");
  const tn = useTranslations("landing.nav");
  const tp = useTranslations("privacy");
  const link = "text-muted-foreground transition-colors hover:text-foreground";
  return (
    <footer className="dark relative isolate overflow-hidden border-t bg-card text-foreground" data-testid="landing-footer">
      <div aria-hidden className="absolute inset-0 -z-10 grid-paper" />
      <div className={`${wrap} grid gap-10 pt-16 pb-12 sm:grid-cols-[1.4fr_1fr_1fr]`}>
        <div className="flex flex-col items-start gap-4">
          <GrowPinLogo className="h-8" />
          <p className="max-w-[32ch] text-sm text-muted-foreground">{t("tagline")}</p>
        </div>
        <nav className="flex flex-col gap-2.5 text-sm" aria-label={t("product")}>
          <span className="eyebrow mb-2">{t("product")}</span>
          <a href="#how" className={link}>{tn("how")}</a>
          <a href="#team" className={link}>{tn("team")}</a>
          <a href="#evidence" className={link}>{tn("evidence")}</a>
        </nav>
        <nav className="flex flex-col gap-2.5 text-sm" aria-label={t("account")}>
          <span className="eyebrow mb-2">{t("account")}</span>
          <Link href="/sign-in" className={link}>{tn("signIn")}</Link>
          <Link href="/sign-up" className={link}>{tn("start")}</Link>
        </nav>
      </div>
      <div className={wrap}>
        <svg aria-hidden viewBox={WORDMARK.viewBox} fill="currentColor" className="h-auto w-full text-foreground/[0.06]">
          {WORDMARK.paths.map((d) => <path key={d} d={d} />)}
        </svg>
        <div className="mt-8 flex flex-wrap justify-between gap-3 border-t py-6 text-xs text-muted-foreground">
          <p><span dir="ltr">© {new Date().getFullYear()}</span> {t("rights")}</p>
          <Link href="/privacy" className="hover:text-foreground" data-testid="footer-privacy">{tp("title")}</Link>
        </div>
      </div>
    </footer>
  );
}
