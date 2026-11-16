import { hasLocale } from "next-intl";
import { type Locale, routing } from "@/i18n/routing";

// Server actions receive `locale` from the client; never trust it when
// building redirect targets.
export function resolveLocale(input: unknown): Locale {
  return hasLocale(routing.locales, input) ? input : routing.defaultLocale;
}
