import { describe, expect, it } from "vitest";
import { parseAgencyInput } from "@/lib/agency/validate";
import { parseFullName, parsePreferences } from "@/lib/prefs/validate";

describe("parsePreferences", () => {
  it("accepts valid locale and theme", () => {
    expect(parsePreferences({ locale: "ar", theme: "light" })).toEqual({
      locale: "ar",
      theme: "light",
    });
    expect(parsePreferences({ theme: "dark" })).toEqual({ theme: "dark" });
  });
  it("rejects unknown values and empty input", () => {
    expect(parsePreferences({ locale: "fr" })).toBeNull();
    expect(parsePreferences({ theme: "blue" })).toBeNull();
    expect(parsePreferences({})).toBeNull();
    expect(parsePreferences(null)).toBeNull();
  });
});

describe("parseFullName", () => {
  it("trims and enforces 1-120 chars", () => {
    expect(parseFullName({ fullName: "  Sara  " })).toBe("Sara");
    expect(parseFullName({ fullName: "   " })).toBeNull();
    expect(parseFullName({ fullName: "x".repeat(121) })).toBeNull();
    expect(parseFullName({ fullName: "x".repeat(120) })).not.toBeNull();
  });
});

describe("parseAgencyInput", () => {
  it("trims the name and upper-cases the country", () => {
    expect(parseAgencyInput({ name: " Nile ", country: "eg" })).toEqual({
      name: "Nile",
      country: "EG",
    });
    expect(parseAgencyInput({ name: "Nile" })?.country).toBeUndefined();
  });
  it("rejects short names and bad countries", () => {
    expect(parseAgencyInput({ name: "x" })).toBeNull();
    expect(parseAgencyInput({ name: "Nile", country: "EGY" })).toBeNull();
  });
});
