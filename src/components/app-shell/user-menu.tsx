"use client";

import { LogOutIcon, ShieldIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { LocaleSwitch } from "@/components/locale-switch";
import { ThemeToggle } from "@/components/theme-toggle";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { signOut } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";

export function UserMenu({
  name,
  email,
  isPlatformAdmin = false,
  labelClassName,
}: {
  name: string;
  email: string;
  isPlatformAdmin?: boolean;
  // Applied to the name, which only shows when the sidebar is open.
  labelClassName?: string;
}) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const [, startTransition] = useTransition();
  const initial = (name || email).trim().charAt(0).toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          data-testid="user-menu"
          aria-label={t("shell.userMenu")}
          className="h-auto w-full justify-start gap-2 p-2"
        >
          <Avatar size="sm">
            <AvatarFallback>{initial}</AvatarFallback>
          </Avatar>
          <span className={cn("truncate text-sm", labelClassName)}>{name || email}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel className="flex flex-col">
          <span className="truncate text-sm font-medium text-foreground">
            {name}
          </span>
          <span className="truncate text-xs font-normal">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <div className="flex items-center justify-between gap-2 px-1.5 py-1">
          <ThemeToggle persist />
          <LocaleSwitch persist />
        </div>
        <DropdownMenuSeparator />
        {isPlatformAdmin && (
          <DropdownMenuItem asChild data-testid="admin-link">
            <Link href="/admin">
              <ShieldIcon aria-hidden />
              {t("admin.menuLink")}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          data-testid="sign-out"
          onSelect={() => startTransition(() => signOut(locale))}
        >
          <LogOutIcon aria-hidden />
          {t("auth.signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
