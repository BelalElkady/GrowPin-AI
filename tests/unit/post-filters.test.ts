import { describe, expect, it } from "vitest";
import { dayIn, daysBetween, filtersHref, monthGrid, parsePostFilters, shiftMonth } from "@/lib/posts/filters";

const CLIENT = "11111111-2222-3333-4444-555555555555";

describe("monthGrid", () => {
  it("covers January 2027 in whole weeks from Sunday", () => {
    const days = monthGrid("2027-01", 0);
    expect(days).toHaveLength(42);
    expect(days[0]).toBe("2026-12-27");
    expect(days[41]).toBe("2027-02-06");
  });

  it("starts the week where told, and needs no extra week for a month that fits", () => {
    expect(monthGrid("2027-01", 1)[0]).toBe("2026-12-28");
    expect(monthGrid("2027-01", 6)[0]).toBe("2026-12-26");
    expect(monthGrid("2026-02", 0)).toHaveLength(28);
  });
});

describe("parsePostFilters", () => {
  it("keeps valid values", () => {
    expect(parsePostFilters({ client: CLIENT, channel: "x", status: "approved", view: "list", month: "2027-03" }, "2026-12-22")).toEqual({
      clientId: CLIENT,
      channel: "x",
      status: "approved",
      view: "list",
      month: "2027-03",
    });
  });

  it("ignores invalid values and falls back to the current month", () => {
    const none = { clientId: null, channel: null, status: null, view: "month", month: "2026-12" };
    expect(parsePostFilters({ client: "x", channel: "myspace", status: "sent", view: "week", month: "2027-13" }, "2026-12-22")).toEqual(none);
    expect(parsePostFilters({ month: ["2027-03", "2027-04"], status: ["approved"] }, "2026-12-22")).toEqual(none);
    expect(parsePostFilters({ month: "0000-01" }, "2026-12-22")).toEqual(none);
  });

  it("takes today from the clock when not told", () => {
    expect(parsePostFilters({}).month).toBe(new Date().toISOString().slice(0, 7));
  });
});

describe("dates", () => {
  it("shifts months over a year's end", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });

  it("counts whole days between two days", () => {
    expect(daysBetween("2026-12-30", "2027-01-02")).toBe(3);
    expect(daysBetween("2027-01-02", "2027-01-02")).toBe(0);
  });

  it("reads the day in a time zone", () => {
    expect(dayIn("Africa/Cairo", new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");
    expect(dayIn("UTC", new Date("2026-12-31T23:00:00Z"))).toBe("2026-12-31");
  });

  it("builds an address from the filters, keeping what the page needs", () => {
    const filters = parsePostFilters({ channel: "x", month: "2027-01" }, "2026-12-22");
    expect(filtersHref("/app/a/content", filters)).toBe("/app/a/content?channel=x&month=2027-01");
    expect(filtersHref("/app/a/projects/c", { ...filters, view: "list", channel: null }, { tab: "content" })).toBe(
      "/app/a/projects/c?tab=content&view=list&month=2027-01",
    );
  });
});
