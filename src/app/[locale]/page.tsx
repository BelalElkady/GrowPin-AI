import { ArrowRightIcon, CheckIcon } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { OutlineArrow } from "@/components/brand/growpin-graphics";
import { LandingNav } from "@/components/landing/landing-nav";
import { ReportPreview } from "@/components/landing/report-preview";
import {
  CtaBand,
  EvidenceSection,
  FactsStrip,
  HowItWorks,
  HubsSection,
  LandingFooter,
  MarketsSection,
  TeamSection,
} from "@/components/landing/landing-sections";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// The public home page. Signed-in visitors see the same page with a button into their workspace.
export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("landing");
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  const signedIn = !!data.user;

  return (
    <div className="flex min-h-screen flex-col">
      <LandingNav signedIn={signedIn} />
      <main className="flex-1">
        <div className="relative isolate overflow-hidden">
          <div aria-hidden className="absolute inset-0 -z-10 grid-paper [mask-image:linear-gradient(to_bottom,black,transparent)]" />
          <OutlineArrow className="absolute -end-24 top-0 -z-10 w-[44rem] text-foreground/5 lg:w-[68rem] lg:text-foreground/10 dark:text-primary/10 dark:lg:text-primary/20" />
          <section className="mx-auto grid w-full max-w-[80rem] items-center gap-14 px-5 py-16 md:px-8 lg:grid-cols-[1.15fr_0.85fr] lg:py-24">
            <div className="flex flex-col items-start gap-6">
              <p className="rise eyebrow flex items-center gap-2.5">
                <span aria-hidden className="h-px w-6 bg-current" />
                {t("footer.tagline")}
              </p>
              <h1 className="rise max-w-[16ch] text-5xl leading-[0.98] font-extrabold text-balance ltr:tracking-tighter rtl:leading-[1.2] sm:text-6xl xl:text-7xl" data-testid="landing-title">
                {t("hero.title")}
              </h1>
              <p className="rise max-w-[56ch] text-lg leading-relaxed text-muted-foreground [--i:1]">{t("hero.subtitle")}</p>
              <div className="rise flex flex-wrap gap-3 [--i:2]">
                {signedIn ? (
                  <Button size="lg" className="rounded-full" asChild>
                    <Link href="/app">{t("nav.openApp")}</Link>
                  </Button>
                ) : (
                  <>
                    <Button size="lg" className="rounded-full" asChild>
                      <Link href="/sign-up" data-testid="hero-start">
                        {t("nav.start")}
                        <ArrowRightIcon className="rtl:-scale-x-100" aria-hidden />
                      </Link>
                    </Button>
                    <Button size="lg" variant="outline" className="rounded-full" asChild>
                      <Link href="/sign-in">{t("nav.signIn")}</Link>
                    </Button>
                  </>
                )}
              </div>
              <p className="rise inline-flex items-center gap-2 text-sm text-muted-foreground [--i:3]">
                <CheckIcon className="size-4 shrink-0 text-chart-1" aria-hidden />
                {t("hero.note")}
              </p>
            </div>
            <div className="rise flex flex-col gap-3 [--i:2]">
              <ReportPreview />
              <p className="ps-1 pt-4 text-xs text-muted-foreground">{t("hero.caption")}</p>
            </div>
          </section>
        </div>
        <FactsStrip />
        <HowItWorks />
        <HubsSection />
        <TeamSection />
        <EvidenceSection />
        <MarketsSection />
        <CtaBand signedIn={signedIn} />
      </main>
      <LandingFooter />
    </div>
  );
}
