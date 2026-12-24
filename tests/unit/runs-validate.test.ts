import { describe, expect, it } from "vitest";
import { answersSchema, SPECIALIST_KEYS, startRunSchema } from "@/lib/runs/validate";

const base = { typeKey: "lead_gen_90", language: "en", brief: "Grow", requested: [] };

describe("startRunSchema", () => {
  it("accepts a valid start and trims the brief", () => {
    expect(startRunSchema.parse({ ...base, brief: "  Grow  " }).brief).toBe("Grow");
  });
  it("rejects a bad type key, a language other than en or ar, and a brief over 8000 characters", () => {
    expect(startRunSchema.safeParse({ ...base, typeKey: "Bad Key" }).success).toBe(false);
    expect(startRunSchema.safeParse({ ...base, language: "fr" }).success).toBe(false);
    expect(startRunSchema.safeParse({ ...base, brief: "x".repeat(8001) }).success).toBe(false);
  });
  it("accepts only known specialists as requested agents", () => {
    expect(startRunSchema.safeParse({ ...base, requested: ["seo", "cro"] }).success).toBe(true);
    expect(startRunSchema.safeParse({ ...base, requested: ["qa_reviewer"] }).success).toBe(false);
    for (const gone of ["sales_enablement", "partnerships"]) expect(startRunSchema.safeParse({ ...base, requested: [gone] }).success).toBe(false);
    expect(SPECIALIST_KEYS).toHaveLength(11);
    expect(startRunSchema.safeParse({ ...base, requested: [...SPECIALIST_KEYS] }).success).toBe(true);
  });
});

describe("answersSchema", () => {
  it("needs one to twenty non-empty answers of at most 2000 characters", () => {
    expect(answersSchema.safeParse(["About 5k"]).success).toBe(true);
    expect(answersSchema.safeParse([]).success).toBe(false);
    expect(answersSchema.safeParse(["  "]).success).toBe(false);
    expect(answersSchema.safeParse(["x".repeat(2001)]).success).toBe(false);
  });
});
