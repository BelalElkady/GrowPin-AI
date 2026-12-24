import { beforeEach, describe, expect, it } from "vitest";
import { isEmpty, readFigures } from "@/lib/systems/figures";
import { SystemFailure } from "@/worker/systems/http";
import { createOdooReader, ODOO_READS } from "@/worker/systems/odoo";

const NOW = new Date("2026-12-24T10:00:00Z");
const ACCESS = { key: "key-1", login: "growpin@sahel.com", address: "https://sahel.odoo.com/web?db=x", database: "sahel" };
type Query = { domain: unknown[]; groupby: string[]; context: Record<string, unknown>; limit?: number };
type Asked = { model: string; method: string; q: Query };
type Row = Record<string, unknown>;

// A pretend Odoo. The rows are written once, in the words of version 19, and turned into what 17 and 18 say.
let version: 18 | 19;
let companies: Row[];
let rows: (a: Asked) => Row[] | SystemFailure;
let asked: Asked[];
let urls: string[];
let headers: Record<string, string>[];
let legacyError: string | null;
let uid: unknown;
// What the older versions answer at the new address.
let newWay: number;
let calls: { path: string; body: Record<string, unknown> }[];

const month = (m: string) => [`${m}-01 00:00:00`, "a label in some language"];
const older = (r: Row): Row =>
  Object.fromEntries(
    Object.entries(r).flatMap(([k, v]): [string, unknown][] => {
      if (k.endsWith(":month")) return [[k, "a label"], ["__range", { [k]: { from: (v as string[])[0], to: "x" } }]];
      return [[k.replace(/:(sum|avg)$/, ""), v]];
    }),
  );
const answer = (a: Asked): Row[] => {
  asked.push(a);
  const r = a.model === "res.company" ? companies : rows(a);
  if (r instanceof SystemFailure) throw r;
  return r;
};
const post = async (url: URL, o: { headers: Record<string, string>; body: unknown }): Promise<unknown> => {
  urls.push(url.href);
  headers.push(o.headers);
  calls.push({ path: url.pathname, body: o.body as Record<string, unknown> });
  const json2 = /^\/json\/2\/([^/]+)\/([^/]+)$/.exec(url.pathname);
  if (json2) {
    if (version !== 19) throw new SystemFailure("bad_answer", newWay);
    return answer({ model: json2[1], method: json2[2], q: o.body as Query });
  }
  const { service, args } = (o.body as { params: { service: string; args: unknown[] } }).params;
  if (legacyError) return { jsonrpc: "2.0", id: 1, error: { code: 200, message: "Odoo Server Error", data: { name: legacyError, debug: "secret trace key-1" } } };
  if (service === "common") return { jsonrpc: "2.0", id: 1, result: uid };
  const [, , , model, method, [domain], kw] = args as [string, number, string, string, string, [unknown[]], Row];
  try {
    return { jsonrpc: "2.0", id: 1, result: answer({ model, method, q: { domain, ...kw } as unknown as Query }).map(older) };
  } catch (e) {
    const name = (e as SystemFailure).code === "access_missing" ? "odoo.exceptions.AccessError" : "odoo.exceptions.UserError";
    return { jsonrpc: "2.0", id: 1, error: { data: { name } } };
  }
};
const read = (over: Partial<typeof ACCESS> = {}) => createOdooReader({ postJson: post as never })({ ...ACCESS, ...over }, { now: NOW, signal: new AbortController().signal });
const has = (a: Asked, field: string, op: string, value: unknown) => a.q.domain.some((d) => JSON.stringify(d) === JSON.stringify([field, op, value]));
const kind = (a: Asked) => {
  if (a.model === "sale.report") return a.q.groupby[0] === "company_id" ? "sellers" : a.q.groupby[0];
  if (has(a, "date_closed", "=", false)) return "undated";
  if (a.q.groupby[0] === "stage_id") return "open";
  if (has(a, "active", "=", false)) return "lost";
  return a.q.groupby[0] === "company_id" ? "priced" : "won";
};
const SAHEL = [1, "Sahel"];
const usual: Record<string, Row[]> = {
  open: [{ stage_id: [4, "Proposal a@b.com"], company_id: SAHEL, __count: 3, "expected_revenue:sum": 900 }],
  won: [
    { "date_closed:month": month("2026-10"), company_id: SAHEL, __count: 3, "expected_revenue:sum": 300, "day_close:avg": 10 },
    { "date_closed:month": month("2026-11"), company_id: SAHEL, __count: 1, "expected_revenue:sum": 0, "day_close:avg": 30 },
  ],
  priced: [{ company_id: SAHEL, __count: 3, "expected_revenue:sum": 300 }],
  lost: [{ "date_closed:month": month("2026-10"), company_id: SAHEL, __count: 1, "expected_revenue:sum": 50 }],
  sellers: [{ company_id: SAHEL, __count: 3 }],
  "date:month": [{ "date:month": month("2026-09"), "price_subtotal:sum": 700 }],
  product_tmpl_id: [{ product_tmpl_id: [9, "Chair for Mona 0100 123 4567"], "price_subtotal:sum": 700 }],
  categ_id: [{ categ_id: [2, "All / Chairs"], "price_subtotal:sum": 700 }],
};

beforeEach(() => {
  version = 19;
  companies = [{ id: 1, currency_id: [74, "EGP"] }];
  rows = (a) => usual[kind(a)] ?? [];
  asked = [];
  urls = [];
  headers = [];
  legacyError = null;
  uid = 7;
  newWay = 404;
  calls = [];
});

describe("Odoo reader", () => {
  it("can only read, and only this", async () => {
    // Whoever adds something here must be sure that it changes nothing in Odoo and reads no person.
    expect(ODOO_READS).toEqual({
      "crm.lead": ["formatted_read_group", "read_group"],
      "sale.report": ["formatted_read_group", "read_group"],
      "res.company": ["search_read"],
    });
    for (version of [19, 18] as const) await read();
    for (const a of asked) expect(ODOO_READS[a.model as keyof typeof ODOO_READS]).toContain(a.method);
    expect(JSON.stringify(asked)).not.toMatch(/partner|user_id|email|phone|"name"/);
  });

  it("speaks to version 19 with the key in a header, at the address alone", async () => {
    await read();
    expect(new Set(urls)).toEqual(new Set(["res.company/search_read", "crm.lead/formatted_read_group", "sale.report/formatted_read_group"].map((p) => `https://sahel.odoo.com/json/2/${p}`)));
    for (const h of headers) expect(h).toEqual({ authorization: "Bearer key-1", "x-odoo-database": "sahel" });
  });

  it.each([404, 303, 400, 405])("falls back to the older interface after a %i, where the key is the password, and finds the same", async (status) => {
    const now = await read();
    version = 18;
    // 17 does not know the address. 18 has a page for browsers there, which leads to its sign-in.
    newWay = status;
    urls = [];
    headers = [];
    expect(await read()).toEqual(now);
    expect(new Set(urls.slice(1))).toEqual(new Set(["https://sahel.odoo.com/jsonrpc"]));
    expect(headers.slice(1).every((h) => Object.keys(h).length === 0)).toBe(true);
  });

  it("does not try the older interface when the newer one refuses", async () => {
    for (const code of ["key_refused", "access_missing"] as const) {
      urls = [];
      const refuse = async (url: URL) => {
        urls.push(url.pathname);
        throw new SystemFailure(code, code === "key_refused" ? 401 : 403);
      };
      const reading = createOdooReader({ postJson: refuse as never })(ACCESS, { now: NOW, signal: new AbortController().signal });
      await expect(reading).rejects.toMatchObject({ code });
      expect(urls).toHaveLength(1);
    }
  });

  it("says to version 19 exactly what it takes", async () => {
    await read();
    const context = { tz: "UTC" };
    const won = [["type", "=", "opportunity"], ["active", "=", true], ["probability", "=", 100], ["stage_id.is_won", "=", true], ["date_closed", ">=", "2025-12-01 00:00:00"]];
    expect(calls[0]).toEqual({ path: "/json/2/res.company/search_read", body: { domain: [], fields: ["currency_id"], context } });
    expect(calls).toContainEqual({
      path: "/json/2/crm.lead/formatted_read_group",
      body: { domain: won, groupby: ["date_closed:month", "company_id"], aggregates: ["__count", "expected_revenue:sum", "day_close:avg"], context },
    });
    expect(calls).toContainEqual({
      path: "/json/2/sale.report/formatted_read_group",
      body: {
        domain: [["state", "=", "sale"], ["date", ">=", "2025-12-01 00:00:00"], ["company_id", "in", [1]]],
        groupby: ["product_tmpl_id"], aggregates: ["__count", "price_subtotal:sum"], order: "price_subtotal:sum desc", limit: 10, context: { ...context, allowed_company_ids: [1] },
      },
    });
  });

  it("says to versions 17 and 18 exactly what they take", async () => {
    version = 18;
    await read();
    const rpc = (service: string, method: string, args: unknown[]) => ({ path: "/jsonrpc", body: { jsonrpc: "2.0", method: "call", id: 1, params: { service, method, args } } });
    const context = { tz: "UTC" };
    const won = [["type", "=", "opportunity"], ["active", "=", true], ["probability", "=", 100], ["stage_id.is_won", "=", true], ["date_closed", ">=", "2025-12-01 00:00:00"]];
    expect(calls[1]).toEqual(rpc("common", "authenticate", ["sahel", "growpin@sahel.com", "key-1", {}]));
    expect(calls[2]).toEqual(rpc("object", "execute_kw", ["sahel", 7, "key-1", "res.company", "search_read", [[]], { fields: ["currency_id"], context }]));
    expect(calls).toContainEqual(
      rpc("object", "execute_kw", ["sahel", 7, "key-1", "crm.lead", "read_group", [won], { fields: ["expected_revenue:sum", "day_close:avg"], groupby: ["date_closed:month", "company_id"], lazy: false, context }]),
    );
    expect(calls).toContainEqual(
      rpc("object", "execute_kw", [
        "sahel", 7, "key-1", "sale.report", "read_group",
        [[["state", "=", "sale"], ["date", ">=", "2025-12-01 00:00:00"], ["company_id", "in", [1]]]],
        { fields: ["price_subtotal:sum"], groupby: ["product_tmpl_id"], lazy: false, context: { ...context, allowed_company_ids: [1] }, orderby: "price_subtotal desc", limit: 10 },
      ]),
    );
  });

  it("says how many closed deals have no date, which no month can count", async () => {
    expect(await read()).not.toHaveProperty("undated");
    rows = (a) => (kind(a) === "undated" ? [{ company_id: SAHEL, __count: 40, "expected_revenue:sum": 1 }, { company_id: false, __count: 2, "expected_revenue:sum": 0 }] : []);
    const f = await read();
    expect(f).toMatchObject({ undated: 42, closed: 0 });
    expect(isEmpty(f)).toBe(false);
  });

  it("reads the errors of the older interface without their text", async () => {
    version = 18;
    uid = false;
    await expect(read()).rejects.toMatchObject({ code: "key_refused" });
    // A database that does not exist.
    for (const [name, code] of [
      ["odoo.exceptions.AccessDenied", "key_refused"],
      ["psycopg2.OperationalError", "key_refused"],
      ["odoo.exceptions.AccessError", "access_missing"],
      ["builtins.ValueError", "bad_answer"],
    ]) {
      legacyError = name;
      const e = (await read().catch((x: unknown) => x)) as SystemFailure;
      expect(e.code, name).toBe(code);
      expect(`${e.stack}${JSON.stringify(e)}`).not.toContain("secret trace");
    }
  });

  it("gives the totals, with names cleaned", async () => {
    const f = await read();
    expect(f).toMatchObject({ provider: "odoo", from: "2025-12-01", to: "2026-12-24", closed: 5, winRate: 0.8, fewDeals: true, unavailable: [], incomplete: false });
    expect(f.open).toEqual([{ pipeline: null, stage: "Proposal [hidden]", slice: { count: 3, money: [{ currency: "EGP", value: 900, count: 3 }] } }]);
    expect(f.months).toHaveLength(13);
    expect(f.months!.find((m) => m.month === "2026-10")).toEqual({
      month: "2026-10",
      won: { count: 3, money: [{ currency: "EGP", value: 300, count: 3 }] },
      lost: { count: 1, money: [{ currency: "EGP", value: 50, count: 1 }] },
    });
    // The one without an amount is counted as won, and left out of the average.
    expect(f.averageSale).toEqual([{ currency: "EGP", value: 100, count: 3 }]);
    // 3 of 10 days and 1 of 30, not the average of 10 and 30.
    expect(f.cycleDays).toBe(15);
    expect(f.revenue).toHaveLength(13);
    expect(f.revenue!.find((r) => r.month === "2026-09")!.money).toEqual([{ currency: "EGP", value: 700, count: 0 }]);
    expect(f.products).toEqual([{ name: "Chair for Mona [hidden]", money: [{ currency: "EGP", value: 700, count: 0 }] }]);
    expect(f.categories![0].name).toBe("All / Chairs");
    expect(readFigures(JSON.parse(JSON.stringify(f)))).toEqual(f);
  });

  it("asks for what the totals mean", async () => {
    await read();
    const of = (k: string) => asked.find((a) => a.model !== "res.company" && kind(a) === k)!;
    const from = "2025-12-01 00:00:00";
    for (const k of ["open", "won", "lost", "priced"]) expect(has(of(k), "type", "=", "opportunity"), k).toBe(true);
    // Open is everything active that is not won, as Odoo itself says it.
    expect(of("open").q.domain).toEqual([["type", "=", "opportunity"], ["active", "=", true], "|", ["probability", "<", 100], ["stage_id.is_won", "=", false]]);
    expect(has(of("won"), "stage_id.is_won", "=", true) && has(of("won"), "probability", "=", 100) && has(of("won"), "date_closed", ">=", from)).toBe(true);
    expect(has(of("lost"), "probability", "=", 0) && has(of("lost"), "date_closed", ">=", from)).toBe(true);
    expect(has(of("priced"), "expected_revenue", ">", 0)).toBe(true);
    expect(has(of("date:month"), "state", "=", "sale") && has(of("date:month"), "date", ">=", from)).toBe(true);
    expect(of("product_tmpl_id").q.limit).toBe(10);
    for (const a of asked) expect(a.q.context.tz).toBe("UTC");
  });

  it("keeps the currencies of two companies apart, and asks for the orders of each currency by itself", async () => {
    companies = [
      { id: 1, currency_id: [74, "EGP"] },
      { id: 2, currency_id: [1, "USD"] },
      { id: 3, currency_id: [74, "EGP"] },
      // An administrator sees it but may not work in it: naming it would fail the whole request.
      { id: 4, currency_id: [74, "EGP"] },
    ];
    rows = (a) => {
      if (kind(a) === "sellers") return [1, 2, 3].map((id) => ({ company_id: [id, "x"], __count: 1 }));
      if (kind(a) === "open")
        return [
          { stage_id: [4, "New"], company_id: SAHEL, __count: 1, "expected_revenue:sum": 100 },
          { stage_id: [4, "New"], company_id: [2, "Gulf"], __count: 2, "expected_revenue:sum": 20 },
          // Belongs to no company: Odoo does not say in which currency.
          { stage_id: [4, "New"], company_id: false, __count: 1, "expected_revenue:sum": 5 },
        ];
      if (kind(a) === "date:month") return [{ "date:month": month("2026-09"), "price_subtotal:sum": (a.q.context.allowed_company_ids as number[]).includes(2) ? 7 : 700 }];
      return [];
    };
    const f = await read();
    expect(f.open).toEqual([{ pipeline: null, stage: "New", slice: { count: 4, money: [{ currency: "EGP", value: 100, count: 1 }, { currency: "USD", value: 20, count: 2 }, { currency: "?", value: 5, count: 1 }] } }]);
    const orders = asked.filter((a) => a.model === "sale.report" && a.q.groupby[0] === "date:month");
    expect(orders.map((a) => a.q.context.allowed_company_ids)).toEqual([[1, 3], [2]]);
    expect(f.revenue!.find((r) => r.month === "2026-09")!.money.map((m) => [m.currency, m.value])).toEqual([["EGP", 700], ["USD", 7]]);
  });

  it.each([19, 18] as const)("keeps the deals when the orders may not be read, and the other way round (version %i)", async (v) => {
    version = v;
    rows = (a) => (a.model === "sale.report" ? new SystemFailure("access_missing", 403) : (usual[kind(a)] ?? []));
    let f = await read();
    expect(f).toMatchObject({ revenue: null, products: null, categories: null, closed: 5 });
    expect(f.unavailable).toEqual([{ part: "revenue", reason: "access_missing" }, { part: "products", reason: "access_missing" }]);
    // The CRM app is not installed.
    rows = (a) => (a.model === "crm.lead" ? new SystemFailure("bad_answer", 404) : (usual[kind(a)] ?? []));
    f = await read();
    expect(f).toMatchObject({ open: null, months: null, winRate: null, closed: 0, fewDeals: false });
    expect(f.unavailable).toEqual([{ part: "pipeline", reason: "not_offered" }, { part: "closed", reason: "not_offered" }]);
    expect(isEmpty(f)).toBe(false);
  });

  it("is a missing permission when neither may be read", async () => {
    rows = () => new SystemFailure("access_missing", 403);
    await expect(read()).rejects.toMatchObject({ code: "access_missing" });
  });

  it("fails as a whole on anything else, so that half a total never passes for all of it", async () => {
    rows = (a) => (a.model === "sale.report" ? new SystemFailure("unreachable", 502) : (usual[kind(a)] ?? []));
    await expect(read()).rejects.toMatchObject({ code: "unreachable" });
    rows = () => [{ hello: 1 }];
    await expect(read()).rejects.toMatchObject({ code: "bad_answer" });
    await expect(read({ address: "not an address" })).rejects.toMatchObject({ code: "blocked_address" });
  });

  it("finds nothing without turning it into zeros", async () => {
    rows = () => [];
    const f = await read();
    expect(isEmpty(f)).toBe(true);
    expect(f.winRate).toBeNull();
  });
});
