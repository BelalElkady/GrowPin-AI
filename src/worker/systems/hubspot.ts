import { type Deal, figuresFromDeals, periodOf } from "@/lib/systems/figures";
import { cleanLabel } from "@/lib/systems/labels";
import { getJson, postJson, SystemFailure } from "./http";
import type { SystemReader } from "./read";

const API = "https://api.hubapi.com";
const VERSION = "2026-09";
const PAGE = 200;
const MAX_DEALS = 50_000;
// HubSpot allows 5 searches a second for the whole account; GrowPin leaves room for the others.
const SEARCH_GAP_MS = 334;
const BUSY_WAITS_MS = [1_000, 2_000, 4_000];
const STAGES_PER_SEARCH = 100;
// Everything a total needs. The deal's name is not among them, and nothing else in an answer is read.
const PROPERTIES = ["amount", "deal_currency_code", "dealstage", "pipeline", "createdate", "closedate"];

export type HubspotDeps = {
  baseUrl: string;
  getJson: typeof getJson;
  postJson: typeof postJson;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  maxDeals?: number;
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === "object" && v !== null ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
function results(v: unknown): Obj[] {
  const r = obj(v).results;
  if (!Array.isArray(r)) throw new SystemFailure("bad_answer");
  return r.map(obj);
}

type Stage = { pipeline: string; stage: string; state: Deal["state"] };

// HubSpot has no totals to ask for, so the deals are read, added up in memory and forgotten. Whether a
// deal is open, won or lost comes from its stage.
export function createHubspotReader(over: Partial<HubspotDeps> = {}): SystemReader {
  const d: HubspotDeps = {
    baseUrl: API,
    getJson,
    postJson,
    now: Date.now,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    ...over,
  };
  const max = d.maxDeals ?? MAX_DEALS;

  return async ({ key }, { now, signal }) => {
    const headers = { authorization: `Bearer ${key}` };
    const url = (path: string) => new URL(d.baseUrl + path);

    const stages = new Map<string, Stage>();
    for (const p of results(await d.getJson(url(`/crm/pipelines/${VERSION}/0-3`), { headers, signal }))) {
      const pipeline = cleanLabel(str(p.label) ?? "?");
      for (const s of (Array.isArray(p.stages) ? p.stages : []).map(obj)) {
        const id = str(s.id);
        const meta = obj(s.metadata);
        const closed = String(meta.isClosed) === "true";
        if (id) stages.set(id, { pipeline, stage: cleanLabel(str(s.label) ?? "?"), state: !closed ? "open" : Number(meta.probability) === 1 ? "won" : "lost" });
      }
    }
    // An account with one currency does not name it on its deals.
    let currency: string | null = null;
    try {
      currency = str(obj(await d.getJson(url("/account-info/v3/details"), { headers, signal })).companyCurrency);
    } catch (e) {
      // Not every key may ask. The currency is then unknown, which is shown as such.
      if (!(e instanceof SystemFailure) || !["access_missing", "bad_answer"].includes(e.code)) throw e;
    }

    let last = Number.NEGATIVE_INFINITY;
    async function search(body: unknown): Promise<Obj[]> {
      for (let attempt = 0; ; attempt++) {
        const wait = last + SEARCH_GAP_MS - d.now();
        if (wait > 0) await d.sleep(wait);
        last = d.now();
        try {
          return results(await d.postJson(url(`/crm/objects/${VERSION}/deals/search`), { headers, signal, body }));
        } catch (e) {
          if (!(e instanceof SystemFailure) || e.code !== "rate_limited" || attempt >= BUSY_WAITS_MS.length) throw e;
          await d.sleep(BUSY_WAITS_MS[attempt]);
        }
      }
    }

    const deals: Deal[] = [];
    let incomplete = false;
    const idsOf = (open: boolean) => [...stages].filter(([, s]) => (s.state === "open") === open).map(([id]) => id);
    const since = { propertyName: "closedate", operator: "GTE", value: String(Date.parse(periodOf(now).from)) };
    const groups = [true, false].flatMap((open) => {
      const ids = idsOf(open);
      return Array.from({ length: Math.ceil(ids.length / STAGES_PER_SEARCH) }, (_, i) => ({
        stages: { propertyName: "dealstage", operator: "IN", values: ids.slice(i * STAGES_PER_SEARCH, (i + 1) * STAGES_PER_SEARCH) },
        more: open ? [] : [since],
        // The open deals come first and take half at most, so that the closed ones are never cut to nothing.
        max: open ? Math.floor(max / 2) : max,
      }));
    });
    for (const g of groups) {
      // One search gives at most 10,000 deals, so each page starts after the last id instead.
      let after = 0;
      for (;;) {
        if (deals.length >= g.max) {
          incomplete = true;
          break;
        }
        const page = await search({
          filterGroups: [{ filters: [g.stages, ...g.more, { propertyName: "hs_object_id", operator: "GT", value: String(after) }] }],
          sorts: [{ propertyName: "hs_object_id", direction: "ASCENDING" }],
          properties: PROPERTIES,
          limit: PAGE,
        });
        for (const row of page) {
          const id = Number(row.id);
          if (!(id > after)) throw new SystemFailure("bad_answer");
          after = id;
          const p = obj(row.properties);
          const stage = stages.get(String(p.dealstage));
          if (!stage) continue;
          const amount = str(p.amount);
          deals.push({
            ...stage,
            amount: amount === null ? null : Number(amount),
            currency: str(p.deal_currency_code) ?? currency,
            created: str(p.createdate),
            closed: str(p.closedate),
          });
        }
        if (page.length < PAGE) break;
      }
    }
    return figuresFromDeals("hubspot", deals, now, incomplete);
  };
}
