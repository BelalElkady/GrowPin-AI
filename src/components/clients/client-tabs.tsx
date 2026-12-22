import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { CLIENT_TABS, type ClientTab, clientTabHref } from "@/lib/clients/tabs";
import { cn } from "@/lib/utils";

export function ClientTabs({ agencyId, clientId, current }: { agencyId: string; clientId: string; current: ClientTab }) {
  const t = useTranslations("clients.tabs");
  return (
    <nav aria-label={t("label")} className="flex gap-6 overflow-x-auto border-b">
      {CLIENT_TABS.map((tab) => (
        <Link
          key={tab}
          href={clientTabHref(agencyId, clientId, tab)}
          aria-current={tab === current ? "page" : undefined}
          data-testid={`client-tab-${tab}`}
          className={cn(
            "shrink-0 border-b-2 border-transparent pb-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground",
            tab === current && "border-primary text-foreground",
          )}
        >
          {t(tab)}
        </Link>
      ))}
    </nav>
  );
}
