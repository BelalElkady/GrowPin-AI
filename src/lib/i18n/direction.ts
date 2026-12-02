import type { Locale } from "@/i18n/routing";

export function getDirection(locale: Locale): "ltr" | "rtl" {
  return locale === "ar" ? "rtl" : "ltr";
}

// The direction of text someone wrote. HTML's dir="auto" looks only at the first letter, so an
// Arabic sentence opening with a brand name would run left to right; this goes by the share of
// Arabic letters (more than 30%, as digests decide). Undefined when there are no letters.
export function textDirection(text: string): "ltr" | "rtl" | undefined {
  const letters = text.match(/\p{L}/gu);
  if (!letters) return undefined;
  const arabic = letters.filter((c) => /\p{Script=Arabic}/u.test(c)).length;
  return arabic / letters.length > 0.3 ? "rtl" : "ltr";
}
