"use client";

import {
  FileCheck2Icon,
  HomeIcon,
  MenuIcon,
  PaletteIcon,
  PlayIcon,
  ReceiptIcon,
  SettingsIcon,
  UsersIcon,
  UserRoundIcon,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { AgencySwitcher } from "@/components/app-shell/agency-switcher";
import { UserMenu } from "@/components/app-shell/user-menu";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Link, usePathname } from "@/i18n/navigation";
import { NotificationBell } from "@/components/app-shell/notification-bell";
import type { NotificationItem } from "@/lib/notifications/queries";
import { cn } from "@/lib/utils";

export type NavKey =
  | "home"
  | "clients"
  | "deliverables"
  | "runs"
  | "brandKit"
  | "team"
  | "billing"
  | "settings";

export const NAV_ITEMS: {
  key: NavKey;
  segment: string;
  icon: LucideIcon;
  available: boolean;
}[] = [
  { key: "home", segment: "", icon: HomeIcon, available: true },
  { key: "clients", segment: "clients", icon: UserRoundIcon, available: true },
  { key: "deliverables", segment: "deliverables", icon: FileCheck2Icon, available: true },
  { key: "runs", segment: "runs", icon: PlayIcon, available: true },
  { key: "brandKit", segment: "brand-kit", icon: PaletteIcon, available: true },
  { key: "team", segment: "team", icon: UsersIcon, available: true },
  { key: "billing", segment: "billing", icon: ReceiptIcon, available: true },
  { key: "settings", segment: "settings", icon: SettingsIcon, available: true },
];

type ShellProps = {
  agencyId: string;
  agencies: { id: string; name: string }[];
  userName: string;
  userEmail: string;
  isPlatformAdmin?: boolean;
  notifications?: { unread: number; items: NotificationItem[]; typeNames: Record<string, { en: string; ar: string }> };
};

function SidebarContent({
  agencyId,
  agencies,
  userName,
  userEmail,
  isPlatformAdmin,
  notifications,
  onNavigate,
}: ShellProps & { onNavigate?: () => void }) {
  const t = useTranslations();
  const pathname = usePathname();
  const base = `/app/${agencyId}`;
  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="flex items-center justify-between gap-2 px-2 pt-1">
        <span className="text-lg font-bold text-primary">{t("common.appName")}</span>
        {notifications && (
          <NotificationBell unread={notifications.unread} items={notifications.items} typeNames={notifications.typeNames} />
        )}
      </div>
      <AgencySwitcher
        agencies={agencies}
        currentId={agencyId}
        onNavigate={onNavigate}
      />
      <nav aria-label={t("shell.mainNav")} className="flex flex-1 flex-col gap-1">
        {NAV_ITEMS.map(({ key, segment, icon: Icon }) => {
          const href = segment ? `${base}/${segment}` : base;
          const active = segment
            ? pathname === href || pathname.startsWith(`${href}/`)
            : pathname === base;
          return (
            <div key={key} className={cn(key === "brandKit" && "mt-3 border-t pt-3")}>
            <Link
              href={href}
              data-testid={`nav-${key}`}
              aria-current={active ? "page" : undefined}
              onClick={onNavigate}
              className={cn(
                "relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-muted",
                active
                  ? "bg-muted text-foreground before:absolute before:inset-y-1.5 before:start-0 before:w-1 before:rounded-full before:bg-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {t(`nav.${key}`)}
            </Link>
            </div>
          );
        })}
      </nav>
      <UserMenu name={userName} email={userEmail} isPlatformAdmin={isPlatformAdmin} />
    </div>
  );
}

export function AppShell({
  children,
  ...props
}: ShellProps & { children: React.ReactNode }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-svh flex-1 flex-col md:flex-row">
      <aside
        data-testid="sidebar"
        className="hidden w-64 shrink-0 border-e bg-card md:block"
      >
        <div className="sticky top-0 h-svh">
          <SidebarContent {...props} />
        </div>
      </aside>
      <header className="flex items-center gap-2 border-b bg-card p-2 md:hidden">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="icon"
              data-testid="mobile-menu"
              aria-label={t("shell.openMenu")}
            >
              <MenuIcon aria-hidden />
            </Button>
          </SheetTrigger>
          <SheetContent side="inline-start" className="p-0">
            <SheetTitle className="sr-only">{t("shell.openMenu")}</SheetTitle>
            <SheetDescription className="sr-only">
              {t("shell.mainNav")}
            </SheetDescription>
            <SidebarContent {...props} onNavigate={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <span className="font-bold text-primary">{t("common.appName")}</span>
      </header>
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col">{children}</div>
      </main>
    </div>
  );
}
