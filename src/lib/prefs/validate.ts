import { hasLocale } from "next-intl";
import { type Locale, routing } from "@/i18n/routing";

export type Theme = "dark" | "light";

export const isTheme = (v: unknown): v is Theme =>
  v === "dark" || v === "light";

// Returns null when nothing valid is supplied or any supplied value is bad.
export function parsePreferences(
  input: unknown,
): { locale?: Locale; theme?: Theme } | null {
  if (!input || typeof input !== "object") return null;
  const { locale, theme } = input as { locale?: unknown; theme?: unknown };
  const out: { locale?: Locale; theme?: Theme } = {};
  if (locale !== undefined) {
    if (!hasLocale(routing.locales, locale)) return null;
    out.locale = locale;
  }
  if (theme !== undefined) {
    if (!isTheme(theme)) return null;
    out.theme = theme;
  }
  return out.locale || out.theme ? out : null;
}

export function parseFullName(input: unknown): string | null {
  const name = String(
    (input as { fullName?: unknown } | null)?.fullName ?? "",
  ).trim();
  return name.length >= 1 && name.length <= 120 ? name : null;
}
