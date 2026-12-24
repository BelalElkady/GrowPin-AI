import { CheckIcon } from "lucide-react";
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
          <OutlineArrow className="absolute -end-24 top-0 -z-10 w-[44rem] text-foreground/5 lg:w-[68rem] lg:text-foreground/10 dark:text-primary/10 dark:lg:text-primary/20" />
          <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-6 py-16 lg:grid-cols-[1.05fr_0.95fr] lg:py-24">
            <div className="flex flex-col items-start gap-6">
              <h1 className="rise max-w-[20ch] text-4xl font-extrabold leading-[1.08] ltr:tracking-tight sm:text-5xl lg:text-6xl" data-testid="landing-title">
                {t("hero.title")}
              </h1>
              <p className="rise max-w-[56ch] text-lg leading-relaxed text-muted-foreground [--i:1]">{t("hero.subtitle")}</p>
              <div className="rise flex flex-wrap gap-3 [--i:2]">
                {signedIn ? (
                  <Button size="lg" asChild>
                    <Link href="/app">{t("nav.openApp")}</Link>
                  </Button>
                ) : (
                  <>
                    <Button size="lg" asChild>
                      <Link href="/sign-up" data-testid="hero-start">{t("nav.start")}</Link>
                    </Button>
                    <Button size="lg" variant="outline" asChild>
                      <Link href="/sign-in">{t("nav.signIn")}</Link>
                    </Button>
                  </>
                )}
              </div>
              <p className="rise inline-flex items-center gap-2 rounded-full bg-muted px-3 py-1.5 text-sm text-muted-foreground [--i:3]">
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
