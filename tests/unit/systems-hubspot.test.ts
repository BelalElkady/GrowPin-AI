import { beforeEach, describe, expect, it } from "vitest";
import { createHubspotReader, type HubspotDeps } from "@/worker/systems/hubspot";
import { SystemFailure } from "@/worker/systems/http";

const NOW = new Date("2026-12-24T10:00:00Z");
const PIPELINES = {
  results: [
    {
      id: "p1",
      label: "Sales a@b.com",
      stages: [
        { id: "s1", label: "Proposal", metadata: { isClosed: "false", probability: "0.4" } },
        { id: "won", label: "Won", metadata: { isClosed: "true", probability: "1.0" } },
        { id: "lost", label: "Lost", metadata: { isClosed: "true", probability: "0.0" } },
      ],
    },
  ],
};
type Body = { filterGroups: { filters: { propertyName: string; operator: string; value?: string; values?: string[] }[] }[]; properties: string[]; limit: number; sorts: unknown };
type Row = { id: string; stage: string; amount?: string; currency?: string; closed?: string };

let rows: Row[];
let bodies: Body[];
let calls: { path: string; auth: string }[];
let clock: number;
let starts: number[];
let fail: ((path: string) => void) | null;

const deps = (): HubspotDeps => ({
  baseUrl: "https://api.hubapi.com",
  now: () => clock,
  sleep: async (ms) => void (clock += ms),
  getJson: async (url, o) => {
    calls.push({ path: url.pathname, auth: o.headers.authorization! });
    fail?.(url.pathname);
    return url.pathname.includes("account-info") ? { companyCurrency: "EGP" } : PIPELINES;
  },
  postJson: async (url, o) => {
    calls.push({ path: url.pathname, auth: o.headers.authorization! });
    starts.push(clock);
    fail?.(url.pathname);
    const body = o.body as Body;
    bodies.push(body);
    const f = body.filterGroups[0].filters;
    const stages = f.find((x) => x.propertyName === "dealstage")!.values!;
    const after = Number(f.find((x) => x.propertyName === "hs_object_id")!.value);
    const page = rows.filter((r) => stages.includes(r.stage) && Number(r.id) > after).slice(0, body.limit);
    return {
      results: page.map((r) => ({
        id: r.id,
        properties: {
          dealname: "Private person",
          amount: r.amount ?? "100",
          deal_currency_code: r.currency ?? null,
          dealstage: r.stage,
          pipeline: "p1",
          createdate: "2026-10-01T00:00:00Z",
          closedate: r.closed ?? "2026-10-11T00:00:00Z",
        },
      })),
    };
  },
});
const read = (maxDeals?: number) =>
  createHubspotReader({ ...deps(), maxDeals })({ key: "pat-1", login: null, address: null, database: null }, { now: NOW, signal: new AbortController().signal });
const some = (n: number, stage: string, from = 1): Row[] => Array.from({ length: n }, (_, i) => ({ id: String(from + i), stage }));

beforeEach(() => {
  rows = [];
  bodies = [];
  calls = [];
  starts = [];
  clock = 0;
  fail = null;
});

describe("HubSpot reader", () => {
  it("asks only for the fields it needs, with the key, and keeps no name", async () => {
    rows = [{ id: "1", stage: "s1" }, { id: "2", stage: "won", currency: "USD" }, { id: "3", stage: "lost", amount: "" }];
    const f = await read();
    for (const b of bodies) expect(b.properties).toEqual(["amount", "deal_currency_code", "dealstage", "pipeline", "createdate", "closedate"]);
    expect(calls.every((c) => c.auth === "Bearer pat-1")).toBe(true);
    expect(JSON.stringify(f)).not.toContain("Private person");
    expect(f.open).toEqual([{ pipeline: "Sales [hidden]", stage: "Proposal", slice: { count: 1, money: [{ currency: "EGP", value: 100, count: 1 }] } }]);
    expect(f.averageSale).toEqual([{ currency: "USD", value: 100, count: 1 }]);
    const october = f.months!.find((m) => m.month === "2026-10")!;
    expect(october.lost).toEqual({ count: 1, money: [] });
    expect(f.winRate).toBe(0.5);
  });

  it("looks for closed deals only within the period, and open ones of any age", async () => {
    await read();
    const [open, closed] = bodies.map((b) => b.filterGroups[0].filters);
    expect(open.find((x) => x.propertyName === "dealstage")!.values).toEqual(["s1"]);
    expect(open.some((x) => x.propertyName === "closedate")).toBe(false);
    expect(closed.find((x) => x.propertyName === "dealstage")!.values).toEqual(["won", "lost"]);
    expect(closed.find((x) => x.propertyName === "closedate")).toEqual({ propertyName: "closedate", operator: "GTE", value: String(Date.UTC(2025, 11, 1)) });
  });

  it("reads page after page by id, at most 3 searches a second", async () => {
    rows = [...some(450, "s1"), ...some(200, "won", 1000)];
    const f = await read();
    expect(f.open![0].slice.count).toBe(450);
    expect(f.closed).toBe(200);
    expect(bodies).toHaveLength(5); // 200, 200, 50 and 200, 0
    for (let i = 3; i < starts.length; i++) expect(starts[i] - starts[i - 3]).toBeGreaterThanOrEqual(1000);
  });

  it("stops at the most deals it may read, and says the totals are not complete", async () => {
    rows = some(500, "won");
    const f = await read(400);
    expect(f.closed).toBe(400);
    expect(f.incomplete).toBe(true);
  });

  it("leaves room for the closed deals however many are open", async () => {
    rows = [...some(900, "s1"), ...some(200, "won", 5000)];
    const f = await read(800);
    expect(f.open![0].slice.count).toBe(400);
    expect(f.closed).toBe(200);
    expect(f.incomplete).toBe(true);
  });

  it("does not turn in circles when the answer is not in order", async () => {
    const d = deps();
    const post = d.postJson;
    d.postJson = async (u, o) => {
      const r = (await post(u, o)) as { results: { id: string }[] };
      return { results: r.results.map((x) => ({ ...x, id: "1" })) };
    };
    rows = some(400, "s1");
    const reading = createHubspotReader(d)({ key: "k", login: null, address: null, database: null }, { now: NOW, signal: new AbortController().signal });
    await expect(reading).rejects.toMatchObject({ code: "bad_answer" });
  });

  it("waits and asks again when HubSpot is busy, a few times", async () => {
    let busy = 2;
    fail = (p) => {
      if (p.endsWith("/search") && busy-- > 0) throw new SystemFailure("rate_limited");
    };
    rows = some(1, "s1");
    expect((await read()).open![0].slice.count).toBe(1);
    fail = (p) => {
      if (p.endsWith("/search")) throw new SystemFailure("rate_limited");
    };
    await expect(read()).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("does not guess the currency when the account does not say", async () => {
    fail = (p) => {
      if (p.includes("account-info")) throw new SystemFailure("access_missing");
    };
    rows = some(1, "won");
    expect((await read()).averageSale).toEqual([{ currency: "?", value: 100, count: 1 }]);
  });

  it("passes on a refused key, even from the currency request", async () => {
    fail = (p) => {
      if (p.includes("account-info")) throw new SystemFailure("key_refused");
    };
    await expect(read()).rejects.toMatchObject({ code: "key_refused" });
  });

  it("refuses an answer of another shape", async () => {
    const d = { ...deps(), getJson: async () => ({ hello: 1 }) };
    const reading = createHubspotReader(d)({ key: "k", login: null, address: null, database: null }, { now: NOW, signal: new AbortController().signal });
    await expect(reading).rejects.toMatchObject({ code: "bad_answer" });
  });
});
