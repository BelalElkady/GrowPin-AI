import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { resolveLandingPath } from "@/lib/agency/landing";
import { getLastAgencyId, getMyAgencies } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function AppIndexPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  setRequestLocale(locale);
  await requireUser(locale, "/app");
  const [agencies, lastAgencyId] = await Promise.all([
    getMyAgencies(),
    getLastAgencyId(),
  ]);
  redirect(
    resolveLandingPath({
      locale,
      lastAgencyId,
      agencyIds: agencies.map((a) => a.id),
    }),
  );
}
