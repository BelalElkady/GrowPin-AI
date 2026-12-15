import type { NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Meta's data deletion callback. Meta posts `signed_request` with no session; the request is only
// filed here, and the worker verifies the signature and deletes the user's connections.
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const signed = form?.get("signed_request");
  if (typeof signed !== "string" || signed === "") return bad();
  const supabase = await createSupabaseServerClient();
  const { data: code, error } = await supabase.rpc("request_meta_deletion", { _signed_request: signed });
  if (error || !code) return bad();
  return Response.json(
    { url: `${publicEnv().siteUrl}/en/meta/deletion/${code}`, confirmation_code: code },
    { headers: { "Cache-Control": "no-store" } },
  );
}

function bad() {
  return Response.json({ error: "invalid_request" }, { status: 400, headers: { "Cache-Control": "no-store" } });
}
