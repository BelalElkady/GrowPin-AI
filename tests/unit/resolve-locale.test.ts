import { describe, expect, it } from "vitest";
import { resolveLocale } from "@/lib/auth/resolve-locale";

describe("resolveLocale", () => {
  it("keeps supported locales", () => {
    expect(resolveLocale("en")).toBe("en");
    expect(resolveLocale("ar")).toBe("ar");
  });
  it("falls back to the default locale", () => {
    for (const bad of ["/evil.com", "//evil.com", "fr", "", null, undefined, 5])
      expect(resolveLocale(bad)).toBe("en");
  });
});
