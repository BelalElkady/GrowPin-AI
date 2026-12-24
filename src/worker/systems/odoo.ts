import { figuresFromGroups, type GroupTotal, periodOf, type SystemFigures } from "@/lib/systems/figures";
import { cleanLabel } from "@/lib/systems/labels";
import { postJson, SystemFailure } from "./http";
import type { SystemReader } from "./read";

// Everything GrowPin may ever ask of an Odoo. Its sales roles can also change data, so this list, and the
// test that repeats it, are what keeps GrowPin a reader. Nothing in it returns a deal or a person.
export const ODOO_READS = {
  "crm.lead": ["formatted_read_group", "read_group"],
  "sale.report": ["formatted_read_group", "read_group"],
  "res.company": ["search_read"], // id and currency_id only
} as const;
type Model = keyof typeof ODOO_READS;
type Grouped = Exclude<Model, "res.company">;

type Obj = Record<string, unknown>;
type Group = { model: Grouped; domain: unknown[]; groupby: string[]; sums: string[]; companies?: number[]; top?: { by: string; limit: number } };
type Api = { companies: () => Promise<unknown>; group: (g: Group) => Promise<unknown> };

const TOP = 10;
// How a version without the new way in answers it: 17 does not know the address, and 18 has a page for
// browsers there, which sends the caller to sign in.
const NO_NEW_WAY = new Set([301, 302, 303, 307, 308, 400, 404, 405, 415]);
const bad = () => new SystemFailure("bad_answer");
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
function rowsOf(v: unknown): Obj[] {
  if (!Array.isArray(v)) throw bad();
  return v.map(obj);
}
// Odoo writes "nothing" as false.
function sum(row: Obj, field: string, how = "sum"): number {
  const v = row[`${field}:${how}`] ?? row[field];
  if (v === false || v === null) return 0;
  if (typeof v !== "number" || !Number.isFinite(v)) throw bad();
  return v;
}
function count(row: Obj): number {
  if (typeof row.__count !== "number" || !Number.isFinite(row.__count)) throw bad();
  return row.__count;
}
function ref(v: unknown): { id: number; name: string } | null {
  if (v === false) return null;
  if (!Array.isArray(v) || typeof v[0] !== "number") throw bad();
  return { id: v[0], name: String(v[1] ?? "") };
}
// The label is for people. 19 puts the first day beside it, 17 and 18 in a range of its own.
function month(row: Obj, key: string): string | null {
  const v = row[key];
  if (v === false) return null;
  const from = Array.isArray(v) ? v[0] : obj(obj(row.__range)[key]).from;
  if (typeof from !== "string" || !/^\d{4}-\d{2}-/.test(from)) throw bad();
  return from.slice(0, 7);
}

export type OdooDeps = { postJson: typeof postJson };

// Odoo adds everything up itself, so no single deal or order is ever sent. Version 19 has a new way in;
// 17 and 18 have only the old one, which takes the key as a password.
export function createOdooReader(deps: OdooDeps = { postJson }): SystemReader {
  return async ({ key, login, address, database }, { now, signal }) => {
    if (!address || !database || !login) throw bad();
    const at = (path: string): URL => {
      try {
        return new URL(path, new URL(address).origin);
      } catch {
        throw new SystemFailure("blocked_address");
      }
    };
    const check = (model: Model, method: string) => {
      if (!(ODOO_READS[model] as readonly string[]).includes(method)) throw bad();
    };
    // Months are cut in UTC, as in every other figure.
    const context = (companies?: number[]) => ({ tz: "UTC", ...(companies ? { allowed_company_ids: companies } : {}) });

    const call = (model: Model, method: string, body: Obj) => {
      check(model, method);
      return deps.postJson(at(`/json/2/${model}/${method}`), { headers: { authorization: `Bearer ${key}`, "x-odoo-database": database }, signal, body });
    };
    const newer: Api = {
      companies: () => call("res.company", "search_read", { domain: [], fields: ["currency_id"], context: context() }),
      group: (g) =>
        call(g.model, "formatted_read_group", {
          domain: g.domain,
          groupby: g.groupby,
          aggregates: ["__count", ...g.sums],
          context: context(g.companies),
          ...(g.top ? { order: `${g.top.by} desc`, limit: g.top.limit } : {}),
        }),
    };

    async function rpc(service: "common" | "object", method: string, args: unknown[]): Promise<unknown> {
      const answer = obj(await deps.postJson(at("/jsonrpc"), { headers: {}, signal, body: { jsonrpc: "2.0", method: "call", id: 1, params: { service, method, args } } }));
      if (answer.error === undefined) return answer.result;
      // Only the kind of error is read: its text and trace may hold anything.
      const name = String(obj(obj(answer.error).data).name);
      if (name === "odoo.exceptions.AccessDenied") throw new SystemFailure("key_refused");
      if (name === "odoo.exceptions.AccessError") throw new SystemFailure("access_missing");
      // There is no such database.
      if (service === "common" && name.startsWith("psycopg2.")) throw new SystemFailure("key_refused");
      // There is no such model: its app is not installed.
      if (name === "odoo.exceptions.UserError") throw new SystemFailure("bad_answer", 404);
      throw bad();
    }
    async function older(): Promise<Api> {
      const uid = await rpc("common", "authenticate", [database, login, key, {}]);
      if (uid === false) throw new SystemFailure("key_refused");
      if (typeof uid !== "number") throw bad();
      const ask = (model: Model, method: string, domain: unknown[], options: Obj) => {
        check(model, method);
        return rpc("object", "execute_kw", [database, uid, key, model, method, [domain], options]);
      };
      return {
        companies: () => ask("res.company", "search_read", [], { fields: ["currency_id"], context: context() }),
        group: (g) =>
          ask(g.model, "read_group", g.domain, {
            fields: g.sums,
            groupby: g.groupby,
            lazy: false,
            context: context(g.companies),
            ...(g.top ? { orderby: `${g.top.by.split(":")[0]} desc`, limit: g.top.limit } : {}),
          }),
      };
    }

    let api = newer;
    let found: Obj[];
    try {
      found = rowsOf(await api.companies());
    } catch (e) {
      // Every Odoo has companies, so this is about the way in. The second try goes to the same site.
      if (!(e instanceof SystemFailure) || !NO_NEW_WAY.has(e.status ?? 0)) throw e;
      api = await older();
      found = rowsOf(await api.companies());
    }
    const currencies = new Map<number, string>();
    for (const c of found) {
      const code = ref(c.currency_id)?.name ?? "";
      if (typeof c.id !== "number") throw bad();
      currencies.set(c.id, /^[A-Z]{3}$/.test(code) ? code : "?");
    }
    if (!currencies.size) throw new SystemFailure("access_missing");
    const each = [...new Set(currencies.values())];
    // A deal of no company counts in the currency of whoever looks, which is only clear when there is one.
    const currencyOf = (row: Obj) => {
      const company = ref(row.company_id);
      return (company ? currencies.get(company.id) : each.length === 1 ? each[0] : null) ?? "?";
    };

    const { from } = periodOf(now);
    const since = `${from} 00:00:00`;
    const total = (row: Obj): GroupTotal => ({ currency: currencyOf(row), count: count(row), value: sum(row, "expected_revenue") });
    const deals = async (domain: unknown[], groupby: string[], sums: string[] = []) =>
      rowsOf(await api.group({ model: "crm.lead", domain: [["type", "=", "opportunity"], ...domain], groupby, sums: ["expected_revenue:sum", ...sums] }));

    async function crm() {
      const won = [["active", "=", true], ["probability", "=", 100], ["stage_id.is_won", "=", true], ["date_closed", ">=", since]];
      const lost = [["active", "=", false], ["probability", "=", 0], ["date_closed", ">=", since]];
      const byMonth = ["date_closed:month", "company_id"];
      const open = await deals([["active", "=", true], "|", ["probability", "<", 100], ["stage_id.is_won", "=", false]], ["stage_id", "company_id"]);
      const wonRows = await deals(won, byMonth, ["day_close:avg"]);
      // Those with an amount, for the average.
      const priced = await deals([...won, ["expected_revenue", ">", 0]], ["company_id"]);
      const lostRows = await deals(lost, byMonth);
      // 17 and 18 give no closing date to a deal that was created as won, as imports do. No month can count it.
      const undated = await deals(
        [["date_closed", "=", false], "|", "&", "&", ["active", "=", true], ["probability", "=", 100], ["stage_id.is_won", "=", true], "&", ["active", "=", false], ["probability", "=", 0]],
        ["company_id"],
      );
      return {
        open: open.map((r) => {
          const stage = ref(r.stage_id);
          return { ...total(r), key: String(stage?.id ?? ""), stage: cleanLabel(stage?.name ?? "?") };
        }),
        won: wonRows.map((r) => ({ ...total(r), month: month(r, "date_closed:month"), days: (r["day_close:avg"] ?? r.day_close ?? false) === false ? null : sum(r, "day_close", "avg") })),
        priced: priced.map(total),
        lost: lostRows.map((r) => ({ ...total(r), month: month(r, "date_closed:month") })),
        undated: undated.reduce((n, r) => n + count(r), 0),
      };
    }

    // Odoo gives orders in the currency of the company one looks as, so each currency is asked for by
    // itself. An order in another currency was turned into its company's by Odoo, as in its own reports.
    async function orders() {
      const out = { revenue: [] as { month: string | null; currency: string; value: number }[], products: [] as Named[], categories: [] as Named[] };
      type Named = { key: string; name: string; currency: string; value: number };
      const confirmed = [["state", "=", "sale"], ["date", ">=", since]];
      // An administrator can see companies it may not work in, and naming one of those fails the request.
      // Without names, Odoo answers for the user's own.
      const own = new Set(rowsOf(await api.group({ model: "sale.report", domain: confirmed, groupby: ["company_id"], sums: [] })).map((r) => ref(r.company_id)?.id));
      for (const currency of each) {
        const companies = [...currencies].filter(([id, c]) => c === currency && own.has(id)).map(([id]) => id);
        if (!companies.length) continue;
        const domain = [...confirmed, ["company_id", "in", companies]];
        const ask = async (by: string, top?: number) =>
          rowsOf(
            await api.group({
              model: "sale.report",
              domain,
              groupby: [by],
              sums: ["price_subtotal:sum"],
              companies,
              ...(top ? { top: { by: "price_subtotal:sum", limit: top } } : {}),
            }),
          );
        for (const r of await ask("date:month")) out.revenue.push({ month: month(r, "date:month"), currency, value: sum(r, "price_subtotal") });
        for (const [field, list] of [["product_tmpl_id", out.products], ["categ_id", out.categories]] as const)
          for (const r of await ask(field, TOP)) {
            const item = ref(r[field]);
            if (item) list.push({ key: String(item.id), name: cleanLabel(item.name), currency, value: sum(r, "price_subtotal") });
          }
      }
      return out;
    }

    // One of the two apps may be missing or closed to the key; the other still counts.
    const unavailable: SystemFigures["unavailable"] = [];
    async function part<T>(parts: SystemFigures["unavailable"][number]["part"][], read: () => Promise<T>): Promise<T | null> {
      try {
        return await read();
      } catch (e) {
        if (!(e instanceof SystemFailure) || (e.code !== "access_missing" && e.status !== 404)) throw e;
        const reason = e.code === "access_missing" ? "access_missing" : "not_offered";
        unavailable.push(...parts.map((p) => ({ part: p, reason }) as const));
        return null;
      }
    }
    const sales = await part(["pipeline", "closed"], crm);
    const sold = await part(["revenue", "products"], orders);
    if (!sales && !sold) throw new SystemFailure("access_missing");
    return figuresFromGroups({ sales, sold, unavailable }, now);
  };
}
