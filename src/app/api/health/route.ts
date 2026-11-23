// A liveness check for uptime monitors. It answers without touching the database, so it says the
// website process is up; the worker's own health is on the admin monitoring page.
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
}
