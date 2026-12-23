"use client";

import {
  CalendarDaysIcon,
  FileCheck2Icon,
  HomeIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PaletteIcon,
  PlayIcon,
  ReceiptIcon,
  SettingsIcon,
  UsersIcon,
  UserRoundIcon,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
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
  | "content"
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
  { key: "clients", segment: "projects", icon: UserRoundIcon, available: true },
  { key: "content", segment: "content", icon: CalendarDaysIcon, available: true },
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
  canCreateAgency?: boolean;
  userName: string;
  userEmail: string;
  isPlatformAdmin?: boolean;
  notifications?: { unread: number; items: NotificationItem[]; typeNames: Record<string, { en: string; ar: string }> };
};

// The sidebar on a wide screen is an icon rail: 56 px wide, opening over the page while the pointer
// is on it, while a menu from it is open, or while keyboard focus is in it. It can be kept open.
// Choosing a link closes it at once (the pointer is still on it, and the start of the page is under
// the open panel); it opens again once the pointer has moved away and come back.
// The parts that only show when it is open fade in with this class (no effect in the mobile sheet).
const SHOW =
  "opacity-0 transition-opacity duration-150 group-data-[hover=true]/side:opacity-100 group-has-[:focus-visible]/side:opacity-100 group-has-[[aria-expanded=true]]/side:opacity-100 group-data-[pinned=true]/side:opacity-100";

const PIN_KEY = "gp-sidebar-pinned";
const PIN_EVENT = "gp-sidebar-pinned-change";

function subscribePin(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(PIN_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(PIN_EVENT, onChange);
  };
}

function readPinned(): boolean {
  try {
    return window.localStorage.getItem(PIN_KEY) === "1";
  } catch {
    return false;
  }
}

function SidebarContent({
  agencyId,
  agencies,
  canCreateAgency = false,
  userName,
  userEmail,
  isPlatformAdmin,
  notifications,
  onNavigate,
  collapsible = false,
  pinned = false,
  onTogglePin,
}: ShellProps & { onNavigate?: () => void; collapsible?: boolean; pinned?: boolean; onTogglePin?: () => void }) {
  const t = useTranslations();
  const pathname = usePathname();
  const base = `/app/${agencyId}`;
  const lab = collapsible ? SHOW : undefined;
  return (
    <div className="flex h-full flex-col gap-3 p-2">
      <div className="flex h-9 items-center gap-2.5 px-3">
        <span aria-hidden className="size-4 shrink-0 rounded-sm bg-primary" />
        <span className={cn("whitespace-nowrap text-lg font-bold text-primary", lab)}>{t("common.appName")}</span>
      </div>
      {notifications && (
        <div className="flex items-center gap-2.5 ps-0.5">
          <NotificationBell unread={notifications.unread} items={notifications.items} typeNames={notifications.typeNames} />
          <span className={cn("whitespace-nowrap text-sm text-muted-foreground", lab)}>{t("notifications.title")}</span>
        </div>
      )}
      <AgencySwitcher agencies={agencies} currentId={agencyId} canCreate={canCreateAgency} onNavigate={onNavigate} labelClassName={lab} />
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
                "group/nav relative flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-200",
                active
                  ? "bg-primary/12 font-semibold text-foreground [&>svg]:text-chart-1"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              <span className={cn("whitespace-nowrap", lab)}>{t(`nav.${key}`)}</span>
            </Link>
            </div>
          );
        })}
      </nav>
      {collapsible && onTogglePin && (
        <button
          type="button"
          onClick={onTogglePin}
          data-testid="sidebar-pin"
          aria-pressed={pinned}
          className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {pinned ? (
            <PanelLeftCloseIcon className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden />
          ) : (
            <PanelLeftOpenIcon className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden />
          )}
          <span className={cn("whitespace-nowrap", lab)}>{pinned ? t("shell.unpinSidebar") : t("shell.pinSidebar")}</span>
        </button>
      )}
      <UserMenu name={userName} email={userEmail} isPlatformAdmin={isPlatformAdmin} labelClassName={lab} />
    </div>
  );
}

export function AppShell({
  children,
  ...props
}: ShellProps & { children: React.ReactNode }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [chose, setChose] = useState(false);
  const pinned = useSyncExternalStore(subscribePin, readPinned, () => false);
  const togglePin = () => {
    try {
      window.localStorage.setItem(PIN_KEY, pinned ? "0" : "1");
    } catch {
      // Not saved, but it still switches for this visit.
    }
    window.dispatchEvent(new Event(PIN_EVENT));
  };
  return (
    <div className="flex min-h-svh flex-1 flex-col md:flex-row">
      <aside
        data-testid="sidebar"
        data-pinned={pinned}
        data-hover={hovered && !chose}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => {
          setHovered(false);
          setChose(false);
        }}
        className="group/side hidden w-14 shrink-0 transition-[width] duration-200 data-[pinned=true]:w-64 md:block"
      >
        <div className="sticky top-0 h-svh">
          <div
            data-testid="sidebar-panel"
            className="absolute inset-y-0 start-0 z-40 w-14 overflow-hidden border-e bg-card transition-[width,box-shadow] duration-200 group-data-[hover=true]/side:w-64 group-data-[hover=true]/side:shadow-xl group-has-[:focus-visible]/side:w-64 group-has-[[aria-expanded=true]]/side:w-64 group-data-[pinned=true]/side:w-64 group-data-[pinned=true]/side:shadow-none"
          >
            <div className="h-svh w-64">
              <SidebarContent {...props} collapsible pinned={pinned} onTogglePin={togglePin} onNavigate={() => setChose(true)} />
            </div>
          </div>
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
