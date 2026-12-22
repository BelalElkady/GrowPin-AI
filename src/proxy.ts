import type { NextRequest } from "next/server";
import createIntlMiddleware from "next-intl/middleware";
import { routing } from "@/i18n/routing";
import { ADDRESS_HEADER, addressOf } from "@/lib/auth/return-path";
import { updateSession } from "@/lib/supabase/proxy";

const intlMiddleware = createIntlMiddleware(routing);

export async function proxy(request: NextRequest) {
  // next-intl hands the request's headers on to the page (see requireUser).
  request.headers.set(ADDRESS_HEADER, addressOf(request));
  // Session refresh must run before intl (see updateSession).
  return updateSession(request, () => intlMiddleware(request));
}

export const config = {
  matcher: ["/((?!api|auth|_next|_vercel|.*\\..*).*)"],
};
