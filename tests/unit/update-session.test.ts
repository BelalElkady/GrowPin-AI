import { NextRequest, NextResponse } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    opts: {
      cookies: {
        setAll: (c: { name: string; value: string; options?: object }[]) => void;
      };
    },
  ) => ({
    auth: {
      getUser: async () => {
        opts.cookies.setAll([{ name: "sb-token", value: "fresh", options: {} }]);
        return { data: { user: null }, error: null };
      },
    },
  }),
}));

import { updateSession } from "@/lib/supabase/proxy";

vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321");
vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");

describe("updateSession", () => {
  it("refreshes cookies before the response is built and copies them onto it", async () => {
    const request = new NextRequest("http://localhost:3000/en/app", {
      headers: { cookie: "sb-token=stale" },
    });
    let seenByNext = "";
    const response = await updateSession(request, () => {
      // what next-intl would snapshot and forward to server components
      seenByNext = new Headers(request.headers).get("cookie") ?? "";
      return NextResponse.redirect("http://localhost:3000/en/sign-in");
    });
    expect(seenByNext).toContain("sb-token=fresh");
    expect(response.status).toBe(307);
    expect(response.cookies.get("sb-token")?.value).toBe("fresh");
  });
});
