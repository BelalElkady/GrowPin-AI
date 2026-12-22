import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ApprovalPageView } from "@/components/approvals/approval-page";
import { ApprovalUnavailable } from "@/components/approvals/approval-unavailable";
import { redirect } from "@/i18n/navigation";
import { getApprovalPage } from "@/lib/approvals/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { logoUrl } from "@/lib/brand/logo-url";

type Props = { params: Promise<{ locale: string; token: string }> };

// Not indexed, its address kept out of the Referer header, and titled by the agency, never GrowPin.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, token } = await params;
  const [t, page] = await Promise.all([
    getTranslations({ locale: resolveLocale(locale), namespace: "approvals.page" }),
    // The page itself says so when it could not be read.
    getApprovalPage(token).catch(() => "failed" as const),
  ]);
  return {
    title: page === "failed" ? t("errorTitle") : page ? `${page.brand.displayName} · ${page.clientName}` : t("unavailableTitle"),
    // The agency's logo in the tab, or nothing.
    icons: { icon: (page !== "failed" && page && logoUrl(page.brand.logoLight)) || "data:," },
    // The app's own description must not show up in a chat preview.
    description: null,
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

// Opening this page records nothing, so a chat app that previews the link decides nothing.
export default async function ApprovalLinkPage({ params }: Props) {
  const { locale: rawLocale, token } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const page = await getApprovalPage(token);
  if (!page) return <ApprovalUnavailable />;
  // The page is in the link's language, whatever the address says.
  if (page.language !== locale) return redirect({ href: `/a/${token}`, locale: page.language });
  return <ApprovalPageView token={token} page={page} />;
}
