import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LocaleSwitch } from "@/components/locale-switch";
import { ThemeToggle } from "@/components/theme-toggle";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { PRIVACY_EMAIL, PRIVACY_SECTIONS, privacyBlocks } from "@/lib/privacy/policy";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({ locale: resolveLocale((await params).locale), namespace: "privacy" });
  return { title: `${t("title")} | GrowPin`, description: t("intro") };
}

// The address in a sentence becomes a link, kept in Latin order inside Arabic text.
function Text({ children }: { children: string }) {
  return children.split(PRIVACY_EMAIL).map((part, i) => (
    <span key={i}>
      {i > 0 && (
        <a href={`mailto:${PRIVACY_EMAIL}`} dir="ltr" className="font-medium underline underline-offset-4">
          {PRIVACY_EMAIL}
        </a>
      )}
      {part}
    </span>
  ));
}

// The privacy policy of the app. Public (no session): Meta's reviewers and crawlers read it too.
export default async function PrivacyPage({ params }: Props) {
  const locale = resolveLocale((await params).locale);
  setRequestLocale(locale);
  const t = await getTranslations("privacy");
  const tc = await getTranslations("common");

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-6 py-3">
          <Link href="/" className="flex items-center gap-2 text-xl font-extrabold">
            <span aria-hidden className="size-3 rounded-sm bg-primary" />
            {tc("appName")}
          </Link>
          <div className="flex items-center gap-2">
            <LocaleSwitch />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-12" data-testid="privacy">
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl font-extrabold sm:text-4xl">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("updated")}</p>
          <p className="leading-relaxed">{t("intro")}</p>
        </div>
        {PRIVACY_SECTIONS.map((id) => (
          <section key={id} id={id} className="flex scroll-mt-6 flex-col gap-3" data-testid="privacy-section">
            <h2 className="text-xl font-bold">{t(`sections.${id}.title`)}</h2>
            {privacyBlocks(t(`sections.${id}.body`, { email: PRIVACY_EMAIL })).map((block, i) =>
              typeof block === "string" ? (
                <p key={i} className="leading-relaxed text-muted-foreground"><Text>{block}</Text></p>
              ) : (
                <ul key={i} className="flex list-disc flex-col gap-2 ps-5 leading-relaxed text-muted-foreground">
                  {block.map((item) => <li key={item}><Text>{item}</Text></li>)}
                </ul>
              ),
            )}
          </section>
        ))}
      </main>
    </div>
  );
}
