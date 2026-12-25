// The addresses of a sign-in with Meta. It runs in a tab of its own: connect, choose a Page when there are
// several, then a last page that tells the tab it was opened from how it ended.

// The codes the last page is given in `?error=`.
const CONNECT_ERRORS = ["denied", "state", "not_allowed", "no_page", "exchange_failed", "expired_choice"] as const;
export type ConnectError = (typeof CONNECT_ERRORS)[number];

export const connectErrorOf = (raw: unknown): ConnectError | null => CONNECT_ERRORS.find((e) => e === raw) ?? null;

export function connectAccountsHref(agencyId: string, clientId: string, locale: string): string {
  return `/api/meta/connect?${new URLSearchParams({ agency: agencyId, client: clientId, locale })}`;
}

// Both without the locale, which next-intl's Link and router add.
export function choosePageHref(agencyId: string, clientId: string, choiceId: string): string {
  return `/app/${agencyId}/projects/${clientId}/accounts/choose?choice=${encodeURIComponent(choiceId)}`;
}
export function accountsDoneHref(agencyId: string, clientId: string, error?: ConnectError): string {
  return `/app/${agencyId}/projects/${clientId}/accounts/done${error ? `?error=${error}` : ""}`;
}
