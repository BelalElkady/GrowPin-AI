import { describe, expect, it } from "vitest";
import { agencyZone, timeZoneOptions } from "@/lib/agency/time-zones";
import { contactSchema, normalizePhone } from "@/lib/contacts/schema";

describe("normalizePhone", () => {
  it("keeps a number with a country code, without its spacing", () => {
    expect(normalizePhone("+20 100 123 4567")).toBe("+201001234567");
    expect(normalizePhone(" +20 (100) 123-4567 ")).toBe("+201001234567");
  });

  it("drops the invisible direction marks of a copied number", () => {
    expect(normalizePhone("\u200E\u2066+20 100\u200F \u202A123\u202C 4567\u2069")).toBe("+201001234567");
  });

  it("reads Arabic and Persian digits and the 00 prefix", () => {
    expect(normalizePhone("٠٠٢٠١٠٠١٢٣٤٥٦٧")).toBe("+201001234567");
    expect(normalizePhone("+۲۰۱۰۰۱۲۳۴۵۶۷")).toBe("+201001234567");
  });

  it.each(["٠١٠٠ ١٢٣ ٤٥٦٧", "0100 123 4567", "", "+0100 123 4567", "+20 100", "+1234567890123456", "+20 100 abc 4567"])(
    "refuses %j",
    (raw) => {
      expect(normalizePhone(raw)).toBeNull();
    },
  );
});

describe("contactSchema", () => {
  const base = { name: "Mona", role: "", language: "ar", email: "", phone: "" };

  it("trims and turns empty email and phone into null", () => {
    expect(contactSchema.parse({ ...base, name: "  Mona  " })).toEqual({ ...base, email: null, phone: null });
  });

  it("normalises the phone", () => {
    expect(contactSchema.parse({ ...base, phone: "0020 100 123 4567" }).phone).toBe("+201001234567");
  });

  it.each([
    ["name", { name: "   " }],
    ["name", { name: "x".repeat(121) }],
    ["role", { role: "x".repeat(121) }],
    ["language", { language: "fr" }],
    ["email", { email: "nonsense" }],
    ["phone", { phone: "0100 123 4567" }],
  ])("refuses a bad %s", (field, bad) => {
    const res = contactSchema.safeParse({ ...base, ...bad });
    expect(res.success).toBe(false);
    expect(res.error?.issues[0].path).toEqual([field]);
  });
});

describe("agency time zone", () => {
  it("is UTC until one is set", () => {
    expect(agencyZone({ timeZone: null })).toBe("UTC");
    expect(agencyZone({ timeZone: "Africa/Cairo" })).toBe("Africa/Cairo");
  });

  // Postgres knows names that Intl does not; formatting with one would throw.
  it.each(["Factory", "posix/Africa/Cairo", ""])("falls back to UTC for %j", (timeZone) => {
    expect(agencyZone({ timeZone })).toBe("UTC");
  });

  it("offers UTC once, with the named zones", () => {
    const zones = timeZoneOptions();
    expect(zones[0]).toBe("UTC");
    expect(zones.filter((z) => z === "UTC")).toHaveLength(1);
    expect(zones).toContain("Africa/Cairo");
  });
});
