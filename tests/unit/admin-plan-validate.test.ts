import { describe, expect, it } from "vitest";
import { grantSchema, planSchema, planStorageSchema, statsDays } from "@/lib/admin/validate";

const plan = { key: "starter", nameEn: "Starter", nameAr: "المبتدئ", runs: 30, clients: 5, seats: 3, concurrent: 1, active: true };
const AGENCY = "11111111-1111-1111-1111-111111111111";

describe("planSchema", () => {
  it("accepts a plan", () => {
    expect(planSchema.safeParse(plan).success).toBe(true);
  });
  it.each([
    ["zero runs", { runs: 0 }],
    ["too many runs", { runs: 1_000_001 }],
    ["fractional clients", { clients: 2.5 }],
    ["zero seats", { seats: 0 }],
    ["concurrency over 100", { concurrent: 101 }],
    ["an empty name", { nameEn: "  " }],
    ["a bad key", { key: "Bad Key" }],
  ])("rejects %s", (_n, over) => {
    expect(planSchema.safeParse({ ...plan, ...over }).success).toBe(false);
  });
});

describe("planStorageSchema", () => {
  it("accepts a whole number of gigabytes from 1 to 10,000", () => {
    for (const gb of [1, 5, 10_000]) expect(planStorageSchema.safeParse({ key: "starter", gb }).success).toBe(true);
  });
  it.each([
    ["nothing", 0],
    ["too much", 10_001],
    ["a fraction", 1.5],
    ["an empty field", Number.NaN],
    ["text", "5"],
  ])("rejects %s", (_n, gb) => {
    expect(planStorageSchema.safeParse({ key: "starter", gb }).success).toBe(false);
  });
  it("rejects a bad key", () => {
    expect(planStorageSchema.safeParse({ key: "Bad Key", gb: 5 }).success).toBe(false);
  });
});

describe("grantSchema", () => {
  const g = { agencyId: AGENCY, planKey: "pilot", reason: "Pilot partner", endsAt: "" };
  it("accepts a grant without an end date, and with a future one", () => {
    expect(grantSchema.safeParse(g).success).toBe(true);
    const r = grantSchema.safeParse({ ...g, endsAt: "2099-06-30" });
    expect(r.success && r.data.endsAt).toBe("2099-06-30T23:59:59.000Z");
  });
  it("rejects a past end date, a missing reason, a non-uuid agency and a bad plan key", () => {
    expect(grantSchema.safeParse({ ...g, endsAt: "2000-01-01" }).success).toBe(false);
    expect(grantSchema.safeParse({ ...g, reason: "   " }).success).toBe(false);
    expect(grantSchema.safeParse({ ...g, reason: "x".repeat(501) }).success).toBe(false);
    expect(grantSchema.safeParse({ ...g, agencyId: "nope" }).success).toBe(false);
    expect(grantSchema.safeParse({ ...g, planKey: "Pilot!" }).success).toBe(false);
    expect(grantSchema.safeParse({ ...g, endsAt: "30/06/2099" }).success).toBe(false);
  });
});

describe("statsDays", () => {
  it("accepts 7, 30 and 90 and falls back to 30", () => {
    expect(statsDays("7")).toBe(7);
    expect(statsDays("90")).toBe(90);
    expect(statsDays("5")).toBe(30);
    expect(statsDays(undefined)).toBe(30);
    expect(statsDays(["7", "90"])).toBe(7);
  });
});
