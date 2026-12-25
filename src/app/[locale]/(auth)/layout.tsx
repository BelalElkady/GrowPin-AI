import { useTranslations } from "next-intl";
import { AuthPanel } from "@/components/auth/auth-panel";
import { GrowPinLogo } from "@/components/brand/growpin-logo";
import { LocaleSwitch } from "@/components/locale-switch";
import { ThemeToggle } from "@/components/theme-toggle";
import { Link } from "@/i18n/navigation";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const t = useTranslations("privacy");
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <AuthPanel />
      <div className="flex min-w-0 flex-col">
        <header className="flex items-center justify-between gap-4 px-6 py-4">
          <Link href="/" className="lg:hidden">
            <GrowPinLogo />
          </Link>
          <div className="ms-auto flex items-center gap-2">
            <LocaleSwitch />
            <ThemeToggle />
          </div>
        </header>
        <main className="flex flex-1 items-center justify-center px-4 py-6">
          <div className="w-full max-w-[27.5rem]">{children}</div>
        </main>
        <footer className="px-6 py-4 text-center text-xs text-muted-foreground">
          <Link href="/privacy" className="underline-offset-4 hover:text-foreground hover:underline" data-testid="auth-privacy">
            {t("title")}
          </Link>
        </footer>
      </div>
    </div>
  );
}
