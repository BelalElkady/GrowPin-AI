import { describe, expect, it } from "vitest";
import { PAGE_SIZE, parseRunFilters, runsQueryString } from "@/lib/runs/filters";

const UUID = "11111111-1111-1111-1111-111111111111";

describe("parseRunFilters", () => {
  it("accepts valid values", () => {
    expect(parseRunFilters({ status: "failed", client: UUID, type: "lead_gen_90", page: "3" })).toEqual({
      status: "failed",
      clientId: UUID,
      typeKey: "lead_gen_90",
      page: 3,
    });
  });

  it("drops an unknown status, a non-uuid client and a malformed type", () => {
    expect(parseRunFilters({ status: "exploded", client: "not-a-uuid", type: "Bad Key!" })).toEqual({
      status: null,
      clientId: null,
      typeKey: null,
      page: 1,
    });
  });

  it.each(["0", "-2", "abc", "1.5", ""])("turns page=%s into page 1", (p) => {
    expect(parseRunFilters({ page: p }).page).toBe(1);
  });

  it("uses the first value when a parameter is repeated, and caps a huge page", () => {
    expect(parseRunFilters({ status: ["queued", "failed"] }).status).toBe("queued");
    expect(parseRunFilters({ page: "99999999999" }).page).toBe(1);
  });

  it("has a fixed page size", () => {
    expect(PAGE_SIZE).toBe(25);
  });
});

describe("runsQueryString", () => {
  it("keeps only the set filters and a page beyond the first", () => {
    expect(runsQueryString({ status: "failed", clientId: null, typeKey: null, page: 1 })).toBe("status=failed");
    expect(runsQueryString({ status: null, clientId: UUID, typeKey: "custom", page: 2 })).toBe(`client=${UUID}&type=custom&page=2`);
    expect(runsQueryString({ status: null, clientId: null, typeKey: null, page: 1 })).toBe("");
  });
});
