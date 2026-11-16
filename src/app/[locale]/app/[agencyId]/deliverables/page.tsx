import { setRequestLocale } from "next-intl/server";
import { ComingSoon } from "@/components/app-shell/coming-soon";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function Page({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  setRequestLocale(resolveLocale((await params).locale));
  return <ComingSoon section="deliverables" />;
}
