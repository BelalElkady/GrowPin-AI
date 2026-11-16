import type { Locale } from "@/i18n/routing";

export function resolveLandingPath(input: {
  locale: Locale;
  lastAgencyId: string | null;
  agencyIds: string[];
}): string {
  const { locale, lastAgencyId, agencyIds } = input;
  if (lastAgencyId && agencyIds.includes(lastAgencyId))
    return `/${locale}/app/${lastAgencyId}`;
  if (agencyIds.length > 0) return `/${locale}/app/${agencyIds[0]}`;
  return `/${locale}/app/new-agency`;
}
