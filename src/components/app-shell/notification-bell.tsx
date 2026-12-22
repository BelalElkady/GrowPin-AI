"use client";

import { BellIcon } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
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
import { badgeText, bellKey, notificationHref, unreadyKey } from "@/lib/notifications/format";
import { markAllNotificationsReadAction } from "@/lib/notifications/actions";
import type { NotificationItem } from "@/lib/notifications/queries";

// The run events and news about posts for the signed-in user: how many are unread, the latest ten, and a way to clear them.
export function NotificationBell({
  unread,
  items,
  typeNames,
}: {
  unread: number;
  items: NotificationItem[];
  typeNames: Record<string, { en: string; ar: string }>;
}) {
  const t = useTranslations("notifications");
  const locale = useLocale() as Locale;
  const format = useFormatter();
  const [pending, startTransition] = useTransition();
  const badge = badgeText(unread);
  const typeName = (key: string) => (locale === "ar" ? typeNames[key]?.ar : typeNames[key]?.en) ?? key;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="relative" data-testid="bell" aria-label={t("open")}>
          <BellIcon className="size-4" aria-hidden />
          {badge && (
            <span
              data-testid="bell-count"
              className="absolute -top-0.5 -end-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-4 text-primary-foreground"
            >
              {badge}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80" data-testid="bell-menu">
        <DropdownMenuLabel className="flex items-center justify-between gap-2">
          <span>{t("title")}</span>
          {unread > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              data-testid="bell-mark-all"
              onClick={(e) => {
                e.preventDefault();
                startTransition(async () => {
                  await markAllNotificationsReadAction(locale);
                });
              }}
            >
              {t("markAll")}
            </Button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-2 py-3 text-sm text-muted-foreground" data-testid="bell-empty">
            {t("empty")}
          </p>
        ) : (
          items.map((n) => {
            const unready = unreadyKey(n);
            return (
              <DropdownMenuItem key={n.id} asChild>
                <Link href={notificationHref(n)} data-testid={`bell-item-${n.id}`} className="flex flex-col items-start gap-0.5">
                  <span className={n.read ? "text-sm text-muted-foreground" : "text-sm font-medium"}>
                    {t(`kind.${bellKey(n)}`, {
                      type: typeName(n.typeKey),
                      client: n.clientName,
                      contact: n.contactName,
                      approved: n.approved,
                      changes: n.changes,
                      unanswered: n.unanswered,
                      waiting: n.waiting,
                    })}
                    {unready && ` ${t(`email.${unready}.open`)}`}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {format.dateTime(new Date(n.createdAt), { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                </Link>
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
