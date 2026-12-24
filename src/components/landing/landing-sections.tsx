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
import { OriginTag } from "@/components/reports/origin-tag";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

const wrap = "mx-auto w-full max-w-6xl px-6";
const h2 = "text-3xl font-extrabold leading-tight ltr:tracking-tight sm:text-4xl";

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
    <section className={`${wrap} py-12`} data-testid="landing-facts">
      <ul className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
        {items.map(({ icon: Icon, k }) => (
          <li key={k} className="flex flex-col gap-2 border-t-2 border-primary pt-4">
            <Icon className="size-5 text-chart-1" aria-hidden />
            <h3 className="font-bold">{t(`${k}.title`)}</h3>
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
    <div className="mt-10 rounded-3xl border bg-card p-6 shadow-card sm:p-8" data-testid="landing-workflow">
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
                      <li key={a} className="rounded-full border px-2 py-0.5 text-[11px] font-medium">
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
  return (
    <section id="how" className={`${wrap} scroll-mt-20 py-20`} data-testid="landing-how">
      <RisingArrows className="mb-5 w-14 text-foreground dark:text-primary" />
      <h2 className={`${h2} max-w-2xl`}>{t("title")}</h2>
      <WorkflowStrip />
      <ol className="mt-12 grid gap-10 lg:grid-cols-3">
        {(["s1", "s2", "s3"] as const).map((s, i) => (
          <li key={s} className="flex flex-col gap-3">
            <span className="text-6xl font-extrabold leading-none text-chart-1" aria-hidden dir="ltr">{i + 1}</span>
            <h3 className="text-xl font-bold">{t(`${s}.title`)}</h3>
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
  const hubs = [
    { k: "strategy", icon: CompassIcon },
    { k: "paid", icon: MegaphoneIcon },
    { k: "content", icon: PenLineIcon },
    { k: "crm", icon: HandshakeIcon },
    { k: "analytics", icon: ChartNoAxesCombinedIcon },
    { k: "reports", icon: FileTextIcon },
  ] as const;
  return (
    <section id="hubs" className={`${wrap} scroll-mt-20 py-20`} data-testid="landing-hubs">
      <div className="flex max-w-2xl flex-col gap-4">
        <h2 className={h2}>{t("title")}</h2>
        <p className="leading-relaxed text-muted-foreground">{t("intro")}</p>
      </div>
      <ul className="mt-12 grid gap-5 md:grid-cols-2">
        {hubs.map(({ k, icon: Icon }) => (
          <li key={k} className="flex flex-col rounded-2xl border bg-card p-6 shadow-card transition-[border-color,box-shadow] duration-300 ease-out-expo hover:border-primary/40 hover:shadow-lift" data-testid="landing-hub">
            <div className="flex items-center gap-3 pb-5">
              <Icon className="size-6 text-chart-1" aria-hidden />
              <h3 className="text-lg font-bold">{t(`${k}.name`)}</h3>
            </div>
            <ul className="flex flex-1 flex-col gap-3 border-t border-dashed py-5">
              {(t.raw(`${k}.points`) as string[]).map((p) => (
                <li key={p} className="flex gap-3 text-sm leading-relaxed">
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-chart-1" aria-hidden />
                  {p}
                </li>
              ))}
            </ul>
            <div className="border-t border-dashed pt-4">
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
    </section>
  );
}

// Who does the work: the Commercial Director, the team and the independent reviewer.
export function TeamSection() {
  const t = useTranslations("landing.team");
  const ta = useTranslations("runs.agents");
  const tv = useTranslations("runs.verdict");
  const specialists = ["strategy", "paid_media", "seo", "content_social", "crm_automation", "sales_manager", "b2b_sales", "sales_planner", "bizdev_manager", "commercial"] as const;
  const points = t.raw("points") as string[];
  return (
    <section id="team" className="scroll-mt-20 border-y bg-card/40 py-20" data-testid="landing-team">
      <div className={`${wrap} grid items-center gap-12 lg:grid-cols-2`}>
        <div className="flex flex-col gap-5">
          <h2 className={h2}>{t("title")}</h2>
          <p className="max-w-[56ch] leading-relaxed text-muted-foreground">{t("body")}</p>
          <ul className="flex flex-col gap-2">
            {points.map((p) => (
              <li key={p} className="flex gap-3 text-sm leading-relaxed">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-3 rounded-2xl border bg-background p-5" aria-hidden>
          <div className="rounded-lg bg-primary px-3 py-2 text-sm font-bold text-primary-foreground">{t("director")}</div>
          <div className="flex flex-wrap gap-2">
            {specialists.map((s) => (
              <span key={s} className="rounded-full border px-3 py-1 text-xs font-medium">{ta(s)}</span>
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
  const items = [
    { k: "clientData", origin: "client_data" },
    { k: "target", origin: "target" },
    { k: "estimate", origin: "assumption" },
    { k: "unknown", origin: "unknown" },
  ] as const;
  return (
    <section id="evidence" className={`${wrap} scroll-mt-20 py-20`} data-testid="landing-evidence">
      <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-start">
        <div className="flex flex-col gap-5">
          <h2 className={h2}>{t("title")}</h2>
          <p className="max-w-[52ch] leading-relaxed text-muted-foreground">{t("body")}</p>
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
  return (
    <section id="brand" className="scroll-mt-20 border-t bg-card/40 py-20" data-testid="landing-markets">
      <div className={`${wrap} grid gap-12 lg:grid-cols-2`}>
        <div className="flex flex-col gap-4">
          <h2 className={h2}>{t("title")}</h2>
          <p className="max-w-[52ch] leading-relaxed text-muted-foreground">{t("body")}</p>
        </div>
        <div className="flex flex-col gap-4 border-s-2 border-primary ps-6">
          <h3 className="text-xl font-bold">{t("brandTitle")}</h3>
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

// The closing band: the one place GrowPin yellow fills the page.
export function CtaBand({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations("landing.cta");
  const tn = useTranslations("landing.nav");
  return (
    <section className="relative isolate overflow-hidden bg-primary text-primary-foreground" data-testid="landing-cta">
      <SolidMark className="absolute -end-16 -top-24 -z-10 w-[36rem] opacity-[0.07]" />
      <div className={`${wrap} flex flex-col items-start justify-between gap-8 py-16 md:flex-row md:items-center`}>
        <div className="flex max-w-xl flex-col gap-3">
          <h2 className={h2}>{t("title")}</h2>
          <p className="text-lg leading-relaxed">{t("body")}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {signedIn ? (
            <Button size="lg" asChild className="bg-[#111] text-white hover:bg-black">
              <Link href="/app">{tn("openApp")}</Link>
            </Button>
          ) : (
            <>
              <Button size="lg" asChild className="bg-[#111] text-white hover:bg-black">
                <Link href="/sign-up">{t("start")}</Link>
              </Button>
              <Button size="lg" variant="outline" asChild className="border-[#111] bg-transparent text-[#111] hover:bg-black/10">
                <Link href="/sign-in">{t("signIn")}</Link>
              </Button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function LandingFooter() {
  const t = useTranslations("landing.footer");
  const tn = useTranslations("landing.nav");
  const tp = useTranslations("privacy");
  return (
    <footer className="border-t" data-testid="landing-footer">
      <div className={`${wrap} grid gap-10 py-12 sm:grid-cols-[1.4fr_1fr_1fr]`}>
        <div className="flex flex-col gap-2">
          <GrowPinLogo />
          <p className="max-w-[32ch] text-sm text-muted-foreground">{t("tagline")}</p>
        </div>
        <nav className="flex flex-col gap-2 text-sm" aria-label={t("product")}>
          <span className="font-bold">{t("product")}</span>
          <a href="#how" className="text-muted-foreground hover:text-foreground">{tn("how")}</a>
          <a href="#team" className="text-muted-foreground hover:text-foreground">{tn("team")}</a>
          <a href="#evidence" className="text-muted-foreground hover:text-foreground">{tn("evidence")}</a>
        </nav>
        <nav className="flex flex-col gap-2 text-sm" aria-label={t("account")}>
          <span className="font-bold">{t("account")}</span>
          <Link href="/sign-in" className="text-muted-foreground hover:text-foreground">{tn("signIn")}</Link>
          <Link href="/sign-up" className="text-muted-foreground hover:text-foreground">{tn("start")}</Link>
        </nav>
      </div>
      <div className={`${wrap} flex flex-wrap justify-between gap-3 border-t py-6 text-xs text-muted-foreground`}>
        <p><span dir="ltr">© {new Date().getFullYear()}</span> {t("rights")}</p>
        <Link href="/privacy" className="hover:text-foreground" data-testid="footer-privacy">{tp("title")}</Link>
      </div>
    </footer>
  );
}
