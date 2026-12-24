// A stand-in for HubSpot and Odoo, for the local job runner (HUBSPOT_FAKE_BASE_URL). The key chooses the answer:
// "pat-good-5512" has deals, "empty" has none, "noscope" may not read deals, "once-..." has deals
// for one read and is down after it, and any other is refused.
import { createServer } from "node:http";

const PORT = 3997;
const DAY = 86_400_000;
const at = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const PIPELINES = [
  {
    id: "default",
    label: "Sales pipeline",
    stages: [
      { id: "proposal", label: "Proposal", metadata: { isClosed: "false", probability: "0.4" } },
      { id: "contract", label: "Contract sent", metadata: { isClosed: "false", probability: "0.9" } },
      { id: "won", label: "Closed won", metadata: { isClosed: "true", probability: "1.0" } },
      { id: "lost", label: "Closed lost", metadata: { isClosed: "true", probability: "0.0" } },
    ],
  },
];
// 2 open worth 60,000 EGP, 3 won worth 90,000 EGP in 10 days each, 1 lost.
const DEALS = [
  ["101", "proposal", "20000", 5, null],
  ["102", "contract", "40000", 9, null],
  ["103", "won", "30000", 30, 20],
  ["104", "won", "25000", 60, 50],
  ["105", "won", "35000", 90, 80],
  ["106", "lost", "15000", 70, 65],
].map(([id, dealstage, amount, created, closed]) => ({
  id,
  properties: { dealname: "PRIVATE-DEAL-NAME", amount, dealstage, pipeline: "default", createdate: at(created), closedate: closed === null ? null : at(closed) },
}));

const used = new Set();
function hubspot(path, key, body) {
  if (key === "noscope") return [403, {}];
  const once = key.startsWith("once-");
  if (once && used.has(key)) return [503, {}];
  if (key !== "pat-good-5512" && key !== "empty" && !once) return [401, {}];
  if (path === "/crm/pipelines/2026-09/0-3") return [200, { results: PIPELINES }];
  if (path === "/account-info/v3/details") return [200, { companyCurrency: "EGP" }];
  if (path !== "/crm/objects/2026-09/deals/search") return [404, {}];
  const filters = body.filterGroups[0].filters;
  const of = (name) => filters.find((f) => f.propertyName === name);
  // The closed deals are the last thing a read asks for.
  if (once && of("closedate")) used.add(key);
  const found = DEALS.filter(
    (d) =>
      key !== "empty" &&
      of("dealstage").values.includes(d.properties.dealstage) &&
      Number(d.id) > Number(of("hs_object_id").value) &&
      (!of("closedate") || Date.parse(d.properties.closedate) >= Number(of("closedate").value)),
  );
  return [200, { total: found.length, results: found.slice(0, body.limit) }];
}

// Odoo has no path of its own: the website keeps only the site of an address. The key "odoo-good-7731"
// works. The database chooses the version: "v18" knows only the older interface, any other is a 19, and
// "noorders" may not read orders.
const day = (m) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m, 1)).toISOString().slice(0, 10) + " 00:00:00"; };
const NILE = [1, "Nile"];
function odooRows(model, q) {
  if (model === "res.company") return [{ id: 1, currency_id: [74, "EGP"] }];
  const by = q.groupby[0];
  const has = (f, v) => q.domain.some((d) => d[0] === f && d[2] === v);
  if (model === "sale.report" && by === "company_id") return [{ company_id: NILE, __count: 3 }];
  if (has("date_closed", false)) return [];
  if (by === "date:month") return [{ "date:month": [day(1), "last month"], __count: 3, "price_subtotal:sum": 120000 }];
  if (by === "product_tmpl_id") return [{ product_tmpl_id: [5, "Dental chair"], __count: 2, "price_subtotal:sum": 100000 }];
  if (by === "categ_id") return [{ categ_id: [2, "Equipment"], __count: 3, "price_subtotal:sum": 120000 }];
  if (by === "stage_id") return [{ stage_id: [3, "Proposition"], company_id: NILE, __count: 7, "expected_revenue:sum": 210000 }];
  if (by === "company_id") return [{ company_id: NILE, __count: 24, "expected_revenue:sum": 480000 }];
  if (has("active", false)) return [{ "date_closed:month": [day(1), "x"], company_id: NILE, __count: 8, "expected_revenue:sum": 90000 }];
  return [{ "date_closed:month": [day(1), "x"], company_id: NILE, __count: 24, "expected_revenue:sum": 480000, "day_close:avg": 21 }];
}
const older = (row) =>
  Object.fromEntries(
    Object.entries(row).flatMap(([k, v]) => (k.endsWith(":month") ? [[k, v[1]], ["__range", { [k]: { from: v[0], to: v[0] } }]] : [[k.replace(/:(sum|avg)$/, ""), v]])),
  );
function odoo(path, headers, body) {
  const at = /^\/json\/2\/([^/]+)\/([^/]+)$/.exec(path);
  if (at) {
    if (headers["x-odoo-database"] === "v18") return [303, {}]; // Its page for browsers leads to the sign-in.
    if (headers.authorization !== "Bearer odoo-good-7731") return [401, {}];
    if (at[1] === "sale.report" && headers["x-odoo-database"] === "noorders") return [403, {}];
    return [200, odooRows(at[1], body)];
  }
  const { service, args } = body.params;
  if (service === "common") return [200, { jsonrpc: "2.0", id: 1, result: args[2] === "odoo-good-7731" ? 7 : false }];
  return [200, { jsonrpc: "2.0", id: 1, result: odooRows(args[3], { domain: args[5][0], ...args[6] }).map(older) }];
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const isOdoo = pathname.startsWith("/json/2/") || pathname === "/jsonrpc";
  if (!isOdoo && !pathname.startsWith("/hubspot/")) return res.end("ok");
  let text = "";
  for await (const chunk of req) text += chunk;
  const key = (req.headers.authorization ?? "").replace("Bearer ", "");
  const body = text ? JSON.parse(text) : null;
  const [status, answer] = isOdoo ? odoo(pathname, req.headers, body) : hubspot(pathname.slice("/hubspot".length), key, body);
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer));
}).listen(PORT, "127.0.0.1");
