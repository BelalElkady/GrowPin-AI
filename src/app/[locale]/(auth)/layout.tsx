import { useTranslations } from "next-intl";
import { OutlineMark } from "@/components/brand/growpin-graphics";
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
    <div className="relative isolate flex min-h-screen flex-col overflow-hidden">
      <OutlineMark className="absolute -bottom-24 -end-32 -z-10 w-[34rem] text-foreground/10 sm:-end-24 sm:w-[52rem] dark:text-primary/15" />
      <header className="flex items-center justify-between gap-4 px-6 py-4">
        <Link href="/" className="flex items-center">
          <GrowPinLogo />
        </Link>
        <div className="flex items-center gap-2">
          <LocaleSwitch />
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-1 items-center justify-center px-6 pb-16">
        <div className="w-full max-w-sm">{children}</div>
      </main>
      <footer className="px-6 py-4 text-center text-xs text-muted-foreground">
        <Link href="/privacy" className="underline-offset-4 hover:text-foreground hover:underline" data-testid="auth-privacy">
          {t("title")}
        </Link>
      </footer>
    </div>
  );
}
