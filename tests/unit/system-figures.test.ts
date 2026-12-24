import { describe, expect, it } from "vitest";
import { type Deal, figuresFromDeals, isEmpty, periodOf, readFigures, sumSlices } from "@/lib/systems/figures";
import { cleanLabel } from "@/lib/systems/labels";

const NOW = new Date("2026-12-24T10:00:00Z");
const deal = (over: Partial<Deal> = {}): Deal => ({
  amount: 100,
  currency: "EGP",
  pipeline: "Sales",
  stage: "Proposal",
  created: "2026-10-01T00:00:00Z",
  closed: "2026-10-11T00:00:00Z",
  state: "won",
  ...over,
});
const figures = (deals: Deal[], now = NOW, incomplete = false) => figuresFromDeals("hubspot", deals, now, incomplete);
const many = (n: number, over: Partial<Deal> = {}) => Array.from({ length: n }, () => deal(over));

describe("periodOf", () => {
  it("is the last 12 full months and this one, across a new year, in UTC", () => {
    const p = periodOf(NOW);
    expect(p).toMatchObject({ from: "2025-12-01", to: "2026-12-24" });
    expect(p.months).toHaveLength(13);
    expect([p.months[0], p.months[1], p.months[12]]).toEqual(["2025-12", "2026-01", "2026-12"]);
    // Already January in Cairo, still December in UTC.
    expect(periodOf(new Date("2026-12-31T23:30:00Z")).months[12]).toBe("2026-12");
    // A day that the earlier month does not have.
    expect(periodOf(new Date("2027-03-31T12:00:00Z")).from).toBe("2026-03-01");
  });
});

describe("figuresFromDeals", () => {
  it("works out the win rate, the average sale and the cycle", () => {
    const f = figures([...many(3), deal({ state: "lost" })]);
    expect(f.winRate).toBe(0.75);
    expect(f.closed).toBe(4);
    expect(f.averageSale).toEqual([{ currency: "EGP", value: 100, count: 3 }]);
    expect(f.cycleDays).toBe(10);
    const october = f.months!.find((m) => m.month === "2026-10")!;
    expect(october).toEqual({
      month: "2026-10",
      won: { count: 3, money: [{ currency: "EGP", value: 300, count: 3 }] },
      lost: { count: 1, money: [{ currency: "EGP", value: 100, count: 1 }] },
    });
  });

  it("says nothing instead of 0 when nothing was closed", () => {
    const f = figures([deal({ state: "open", closed: null })]);
    expect(f.winRate).toBeNull();
    expect(f.cycleDays).toBeNull();
    expect(f.averageSale).toEqual([]);
    expect(f.months).toHaveLength(13);
    expect(isEmpty(f)).toBe(false);
    expect(isEmpty(figures([]))).toBe(true);
  });

  it("never adds currencies together, and counts deals without an amount", () => {
    const f = figures([deal(), deal({ amount: 50, currency: "USD" }), deal({ amount: null })]);
    const won = f.months!.find((m) => m.month === "2026-10")!.won;
    expect(won.count).toBe(3);
    expect(won.money).toEqual([
      { currency: "EGP", value: 100, count: 1 },
      { currency: "USD", value: 50, count: 1 },
    ]);
    expect(f.averageSale).toEqual([
      { currency: "EGP", value: 100, count: 1 },
      { currency: "USD", value: 50, count: 1 },
    ]);
  });

  it("does not guess the currency of an amount that has none", () => {
    expect(figures([deal({ currency: null })]).averageSale).toEqual([{ currency: "?", value: 100, count: 1 }]);
  });

  it("groups the open deals by pipeline and stage, whenever they were made", () => {
    const f = figures([
      deal({ state: "open", closed: "2027-03-01T00:00:00Z", created: "2020-01-01T00:00:00Z" }),
      deal({ state: "open", closed: null }),
      deal({ state: "open", closed: null, pipeline: "Renewals" }),
    ]);
    expect(f.open).toEqual([
      { pipeline: "Sales", stage: "Proposal", slice: { count: 2, money: [{ currency: "EGP", value: 200, count: 2 }] } },
      { pipeline: "Renewals", stage: "Proposal", slice: { count: 1, money: [{ currency: "EGP", value: 100, count: 1 }] } },
    ]);
  });

  it("marks fewer than 20 closed deals", () => {
    expect(figures(many(19)).fewDeals).toBe(true);
    expect(figures(many(20)).fewDeals).toBe(false);
  });

  it("leaves out closed deals with no date or one outside the period, and impossible cycles", () => {
    const f = figures([
      deal(),
      deal({ closed: null }),
      deal({ closed: "2020-01-01T00:00:00Z" }),
      deal({ closed: "not a date" }),
      deal({ created: "2026-11-01T00:00:00Z" }),
      deal({ created: null }),
    ]);
    expect(f.closed).toBe(3);
    expect(f.cycleDays).toBe(10);
  });

  it("never holds a number that is not one", () => {
    const f = figures([deal({ amount: Number.NaN }), deal({ amount: Number.POSITIVE_INFINITY, state: "open" })]);
    expect(JSON.stringify(f)).not.toMatch(/NaN|Infinity/);
    expect(f.averageSale).toEqual([]);
    expect(readFigures(JSON.parse(JSON.stringify(f)))).toEqual(f);
  });

  it("says what HubSpot does not give, and what is incomplete", () => {
    const f = figures([deal()], NOW, true);
    expect(f.incomplete).toBe(true);
    expect([f.revenue, f.products, f.categories]).toEqual([null, null, null]);
    expect(f.unavailable).toEqual([
      { part: "revenue", reason: "not_offered" },
      { part: "products", reason: "not_offered" },
    ]);
  });

  it("keeps the 100 largest stages and says that some are missing", () => {
    const f = figures(Array.from({ length: 130 }, (_, i) => deal({ state: "open", stage: `S${i}`, amount: i })));
    expect(f.open).toHaveLength(100);
    expect(f.incomplete).toBe(true);
  });
});

describe("sumSlices", () => {
  it("adds slices up, each currency on its own, and changes none of them", () => {
    const egp = { count: 2, money: [{ currency: "EGP", value: 10, count: 1 }] };
    const both = { count: 1, money: [{ currency: "EGP", value: 5, count: 1 }, { currency: "USD", value: 1, count: 1 }] };
    expect(sumSlices([egp, both])).toEqual({ count: 3, money: [{ currency: "EGP", value: 15, count: 2 }, { currency: "USD", value: 1, count: 1 }] });
    expect(egp.money[0].value).toBe(10);
  });
});

describe("the size of the figures", () => {
  it("stays under what the database takes: the smallest stages go, and the totals say so", () => {
    const deals = Array.from({ length: 100 }, (_, i) =>
      Array.from({ length: 12 }, (_, c) => deal({ state: "open", closed: null, stage: `${i} ${"م".repeat(76)}`, pipeline: "خ".repeat(80), currency: `C${String.fromCharCode(65 + c)}X`, amount: 1000 - i + 0.55 })),
    ).flat();
    const f = figures(deals);
    // Postgres writes a space after each colon and comma.
    const stored = JSON.stringify(f).replace(/[:,]/g, "$& ");
    expect(new TextEncoder().encode(stored).length).toBeLessThanOrEqual(65_536);
    expect(f.incomplete).toBe(true);
    expect(f.open![0].stage.startsWith("0 ")).toBe(true);
  });
});

describe("readFigures", () => {
  it("refuses what is not figures", () => {
    for (const v of [null, 1, "x", [], {}, { version: 2 }, { ...figures([deal()]), months: "x" }, { ...figures([deal()]), open: [{ stage: 1 }] }])
      expect(readFigures(v)).toBeNull();
  });
});

describe("cleanLabel", () => {
  it("hides emails and phone numbers", () => {
    expect(cleanLabel("Call a@b.com +20 100 123 4567")).toBe("Call [hidden] [hidden]");
    expect(cleanLabel("اتصل ٠١٠٠١٢٣٤٥٦٧")).toBe("اتصل [hidden]");
    expect(cleanLabel("Follow up (0100) 123-4567 today")).toBe("Follow up [hidden] today");
  });
  it("keeps ordinary names", () => {
    for (const s of ["Phase 2", "iPhone 15 Pro", "Contract 2026", "عرض السعر", "Sub-total 1,500", "Plan 2025-2026"]) expect(cleanLabel(s)).toBe(s);
  });
  it("is one short line", () => {
    expect(cleanLabel("  a\n\tb\u202e  c ")).toBe("a b c");
    expect([...cleanLabel("ع".repeat(200))]).toHaveLength(80);
    expect(cleanLabel(" \n ")).toBe("?");
  });
});
