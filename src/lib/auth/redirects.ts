import { type Locale, routing } from "@/i18n/routing";
import { resolveLocale } from "./resolve-locale";
import { safeNextPath } from "./safe-next";

// Pure helpers shared by sign-up, /auth/callback and /auth/confirm.
//
// Email confirmation scheme (see README, "Confirmation email template"):
//   sign-up sends emailRedirectTo = <site>/auth/callback?next=<path>
//   the template links to <site>/auth/confirm?token_hash=..&type=email&next={{ .RedirectTo }}
// so /auth/confirm receives the whole callback URL as `next` and unwraps the
// inner path. If the default Supabase template is still in place, the user
// lands on /auth/callback with a PKCE code instead, which also honours `next`.

export const AUTH_ERRORS = ["confirm_failed", "auth_failed"] as const;
export type AuthErrorCode = (typeof AUTH_ERRORS)[number];

// Whitelist: the sign-in page never echoes raw query text.
export function parseAuthError(input: unknown): AuthErrorCode | null {
  return (AUTH_ERRORS as readonly unknown[]).includes(input)
    ? (input as AuthErrorCode)
    : null;
}

export function appHome(locale: Locale): string {
  return `/${locale}/app`;
}

// The locale is the first path segment ("/ar/invite/x" -> "ar").
export function localeFromPath(path: string | null | undefined): Locale {
  return resolveLocale(path?.split(/[/?#]/)[1]);
}

const AUTH_ROUTES = new Set(["/auth/callback", "/auth/confirm"]);

/**
 * Turns a `next` value into a safe same-site path, or null.
 * Accepts a path ("/ar/invite/x") or an absolute URL on one of `origins`
 * (Supabase's RedirectTo). One level of /auth/callback?next=... wrapping is
 * unwrapped; anything else off-site or malformed is rejected.
 */
export function resolveAuthNext(
  raw: string | null | undefined,
  origins: readonly string[],
): string | null {
  if (!raw || typeof raw !== "string") return null;
  let candidate: string | null = raw;
  if (!raw.startsWith("/")) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return null;
    }
    const allowed = origins.some((o) => {
      try {
        return new URL(o).origin === url.origin;
      } catch {
        return false;
      }
    });
    if (!allowed) return null;
    candidate = `${url.pathname}${url.search}${url.hash}`;
  }
  const safe = safeNextPath(candidate, "");
  if (!safe) return null;
  const parsed = new URL(safe, "http://x");
  if (AUTH_ROUTES.has(parsed.pathname)) {
    const inner = parsed.searchParams.get("next");
    if (!inner?.startsWith("/")) return null;
    const unwrapped = new URL(inner, "http://x");
    if (AUTH_ROUTES.has(unwrapped.pathname)) return null;
    return safeNextPath(inner, "") || null;
  }
  if (parsed.pathname === "/") return null;
  return safe;
}

// emailRedirectTo for sign-up: keeps the sanitized `next` (or the app home in
// the sign-up locale) so the language and any pending invite survive.
export function buildConfirmRedirect(
  siteUrl: string,
  locale: Locale,
  next: string | null | undefined,
): string {
  const target = safeNextPath(next, appHome(resolveLocale(locale)));
  return `${siteUrl.replace(/\/+$/, "")}/auth/callback?next=${encodeURIComponent(target)}`;
}

export function signInErrorPath(
  locale: Locale,
  code: AuthErrorCode,
  next?: string | null,
): string {
  const q = new URLSearchParams({ error: code });
  if (next) q.set("next", next);
  return `/${locale}/sign-in?${q.toString()}`;
}

// Where an auth route sends the user: `next` when valid, else the app home in
// the locale found in `next`, else `fallbackLocale`.
export function postAuthTarget(
  rawNext: string | null | undefined,
  origins: readonly string[],
  fallbackLocale: Locale = routing.defaultLocale,
): { next: string | null; locale: Locale; path: string } {
  const next = resolveAuthNext(rawNext, origins);
  const locale = next ? localeFromPath(next) : fallbackLocale;
  return { next, locale, path: next ?? appHome(locale) };
}
