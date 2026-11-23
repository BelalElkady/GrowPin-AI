import { useFormatter, useTranslations } from "next-intl";
import type { SupportContext } from "@/lib/agency/queries";

// Shown on every page while someone is looking in through a support grant.
export function SupportBanner({ support, agencyName }: { support: SupportContext; agencyName: string }) {
  const t = useTranslations("support.banner");
  const format = useFormatter();
  return (
    <div role="status" data-testid="support-banner" className="border-b border-amber-500/50 bg-amber-500/10 px-6 py-2 text-sm">
      <bdi>{t("text", { client: support.clientName, agency: agencyName, until: format.dateTime(new Date(support.expiresAt), { dateStyle: "medium", timeStyle: "short" }) })}</bdi>
    </div>
  );
}
