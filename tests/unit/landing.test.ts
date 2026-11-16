import { describe, expect, it } from "vitest";
import { resolveLandingPath } from "@/lib/agency/landing";

describe("resolveLandingPath", () => {
  it("uses last agency when still a member", () => {
    expect(resolveLandingPath({ locale: "en", lastAgencyId: "b", agencyIds: ["a", "b"] })).toBe("/en/app/b");
  });
  it("falls back to the first agency when last is gone", () => {
    expect(resolveLandingPath({ locale: "ar", lastAgencyId: "gone", agencyIds: ["a"] })).toBe("/ar/app/a");
  });
  it("sends agency-less users to onboarding", () => {
    expect(resolveLandingPath({ locale: "en", lastAgencyId: null, agencyIds: [] })).toBe("/en/app/new-agency");
  });
});
