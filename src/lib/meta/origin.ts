// Where a person started connecting an account, and goes back to: the guided setup, the project's profile,
// or the start window of a content calendar.
export const ACCOUNT_ORIGINS = ["setup", "profile", "calendar"] as const;
export type AccountOrigin = (typeof ACCOUNT_ORIGINS)[number];

export const accountOrigin = (raw: unknown): AccountOrigin => ACCOUNT_ORIGINS.find((o) => o === raw) ?? "profile";

// Every link that starts Meta's sign-in for a project.
export function connectAccountsHref(o: { agencyId: string; clientId: string; locale: string; from: AccountOrigin }): string {
  return `/api/meta/connect?${new URLSearchParams({ agency: o.agencyId, client: o.clientId, locale: o.locale, from: o.from })}`;
}

// The page where one of several Pages is picked, without the locale.
export function choosePageHref(agencyId: string, clientId: string, choiceId: string, from: AccountOrigin | undefined): string {
  const back = from && from !== "profile" ? `&from=${from}` : "";
  return `/app/${agencyId}/projects/${clientId}/accounts/choose?choice=${encodeURIComponent(choiceId)}${back}`;
}

// The codes /api/meta/callback and the choose page send back in `?account_error=`.
const CONNECT_ERRORS = ["denied", "state", "not_allowed", "no_page", "exchange_failed", "expired_choice"] as const;
export type ConnectError = (typeof CONNECT_ERRORS)[number];

export const connectErrorOf = (raw: string | null): ConnectError | null => CONNECT_ERRORS.find((e) => e === raw) ?? null;
