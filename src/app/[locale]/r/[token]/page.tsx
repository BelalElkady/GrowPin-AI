import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SharedReportView } from "@/components/share/shared-report-view";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { logoUrl } from "@/lib/brand/logo-url";
import { getSharedReport } from "@/lib/share/queries";

type Props = { params: Promise<{ locale: string; token: string }> };

// A shared link must not be indexed or leak its address through the Referer header, and the
// tab title is the agency's, never GrowPin's.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const shared = await getSharedReport(token);
  return {
    title: shared ? `${shared.brand.display_name}${shared.client_name ? ` · ${shared.client_name}` : ""}` : "Report",
    icons: { icon: logoUrl(shared?.brand.logo_light ?? null) ?? "data:," },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function SharedReportPage({ params }: Props) {
  const { locale: rawLocale, token } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const [t, shared] = await Promise.all([getTranslations("share.public"), getSharedReport(token)]);
  // Unknown, revoked and expired links look the same.
  if (!shared)
    return (
      <div className="light flex min-h-screen items-center justify-center bg-background p-6 text-foreground" data-testid="shared-unavailable">
        <div className="flex max-w-md flex-col gap-2 text-center">
          <h1 className="text-xl font-semibold">{t("unavailableTitle")}</h1>
          <p className="text-sm text-muted-foreground">{t("unavailableBody")}</p>
        </div>
      </div>
    );
  return <SharedReportView shared={shared} />;
}
