import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LocaleSwitch } from "@/components/locale-switch";
import { ThemeToggle } from "@/components/theme-toggle";
import { Link } from "@/i18n/navigation";
import { isPlatformAdmin } from "@/lib/admin/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale: rawLocale } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, "/admin");
  if (!(await isPlatformAdmin())) notFound();
  const t = await getTranslations("admin");
  return (
    <div data-testid="admin-shell" className="flex min-h-svh flex-1 flex-col">
      <header className="flex items-center justify-between gap-4 border-b bg-card px-6 py-3">
        <div className="flex items-center gap-4">
          <Link href="/admin" className="font-bold">
            {t("title")}
          </Link>
          <nav className="flex items-center gap-3 text-sm" aria-label={t("nav.label")}>
            <Link href="/admin" data-testid="admin-nav-agents" className="underline-offset-4 hover:underline">
              {t("nav.agents")}
            </Link>
            <Link href="/admin/deliverables" data-testid="admin-nav-deliverables" className="underline-offset-4 hover:underline">
              {t("nav.deliverables")}
            </Link>
            <Link href="/admin/plans" data-testid="admin-nav-plans" className="underline-offset-4 hover:underline">
              {t("nav.plans")}
            </Link>
            <Link href="/admin/agencies" data-testid="admin-nav-agencies" className="underline-offset-4 hover:underline">
              {t("nav.agencies")}
            </Link>
            <Link href="/admin/support" data-testid="admin-nav-support" className="underline-offset-4 hover:underline">
              {t("nav.support")}
            </Link>
            <Link href="/admin/monitoring" data-testid="admin-nav-monitoring" className="underline-offset-4 hover:underline">
              {t("nav.monitoring")}
            </Link>
          </nav>
          <Link
            href="/app"
            className="text-sm text-muted-foreground underline underline-offset-4"
          >
            {t("backToApp")}
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <LocaleSwitch />
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 p-6">{children}</main>
    </div>
  );
}
