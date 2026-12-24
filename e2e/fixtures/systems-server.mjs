// A stand-in for HubSpot, for the local job runner (HUBSPOT_FAKE_BASE_URL). The key chooses the answer:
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

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (!pathname.startsWith("/hubspot/")) return res.end("ok");
  let text = "";
  for await (const chunk of req) text += chunk;
  const key = (req.headers.authorization ?? "").replace("Bearer ", "");
  const [status, answer] = hubspot(pathname.slice("/hubspot".length), key, text ? JSON.parse(text) : null);
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(answer));
}).listen(PORT, "127.0.0.1");
