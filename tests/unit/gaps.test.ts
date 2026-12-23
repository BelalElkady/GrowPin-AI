import { describe, expect, it } from "vitest";
import { computeGaps } from "@/lib/knowledge/gaps";

describe("computeGaps", () => {
  it("reports every required field when there are no facts", () => {
    expect(computeGaps([])).toHaveLength(8);
    expect(computeGaps([])[0]).toEqual({ key: "company", reason: "absent" });
  });

  it("does not report a field with a usable fact", () => {
    expect(
      computeGaps([{ field: "industry", value: "Retail", source: "verified" }]).map((g) => g.key),
    ).not.toContain("industry");
  });

  it("reports missing and outdated facts", () => {
    expect(computeGaps([{ field: "industry", value: null, source: "missing" }])).toContainEqual({ key: "industry", reason: "missing" });
    expect(computeGaps([{ field: "industry", value: "x", source: "outdated" }])).toContainEqual({ key: "industry", reason: "outdated" });
  });

  it("never reports an optional field", () => {
    expect(computeGaps([{ field: "budget", value: null, source: "missing" }])).toHaveLength(8);
  });
});
