import { createServerClient } from "@supabase/ssr";
import type { NextRequest, NextResponse } from "next/server";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";

type CookieToSet = Parameters<NextResponse["cookies"]["set"]>;

/**
 * Refreshes the Supabase session and writes the refreshed cookies onto the
 * response produced by `createResponse`.
 *
 * ORDER MATTERS: the refresh runs BEFORE `createResponse` (the next-intl
 * middleware). next-intl snapshots `request.headers` (including the cookie
 * header) when it builds its response and forwards that snapshot to server
 * components. Updating `request.cookies` first means the RSC render sees the
 * fresh tokens instead of refreshing again with an already-spent refresh token.
 * The collected Set-Cookie entries are then copied onto whatever response
 * comes back, including redirects.
 */
export async function updateSession(
  request: NextRequest,
  createResponse: () => NextResponse | Promise<NextResponse>,
): Promise<NextResponse> {
  const pending: CookieToSet[] = [];
  const supabase = createServerClient<Database>(
    publicEnv().supabaseUrl,
    publicEnv().supabaseAnonKey,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(toSet) {
          for (const { name, value, options } of toSet) {
            request.cookies.set(name, value);
            pending.push([name, value, options]);
          }
        },
      },
    },
  );
  await supabase.auth.getUser();
  const response = await createResponse();
  for (const args of pending) response.cookies.set(...args);
  return response;
}
