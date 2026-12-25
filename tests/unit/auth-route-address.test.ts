import type { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Behind the reverse proxy the server sees its own address (0.0.0.0:3000) in request.url. A person
// must always be sent to the public one.
const INTERNAL = "https://0.0.0.0:3000";
const SITE = "https://app.example.com";

const auth = { exchangeCodeForSession: vi.fn(), verifyOtp: vi.fn() };
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth }) }));
vi.mock("@/lib/env", () => ({ publicEnv: () => ({ siteUrl: SITE }) }));

import { GET as callback } from "@/app/auth/callback/route";
import { GET as confirm } from "@/app/auth/confirm/route";

const go = async (route: typeof callback, path: string) =>
  (await route(new Request(`${INTERNAL}${path}`) as NextRequest)).headers.get("location");

describe("auth routes send people to the public address", () => {
  beforeEach(() => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    auth.verifyOtp.mockResolvedValue({ data: { user: null }, error: null });
  });

  it("after a Google sign-in", async () => {
    expect(await go(callback, "/auth/callback?code=c&next=%2Far%2Fapp")).toBe(`${SITE}/ar/app`);
  });

  it("after a Google sign-in that failed", async () => {
    expect(await go(callback, "/auth/callback?error=access_denied&next=%2Fen%2Fapp")).toBe(
      `${SITE}/en/sign-in?error=auth_failed&next=%2Fen%2Fapp`,
    );
  });

  it("after a confirmation link and a password reset link", async () => {
    expect(await go(confirm, "/auth/confirm?token_hash=h&type=email&next=%2Fen%2Fapp")).toBe(`${SITE}/en/app`);
    expect(await go(confirm, "/auth/confirm?token_hash=h&type=recovery")).toBe(`${SITE}/en/reset-password`);
  });

  it("after a confirmation link that failed", async () => {
    auth.verifyOtp.mockResolvedValue({ data: { user: null }, error: new Error("expired") });
    expect(await go(confirm, "/auth/confirm?token_hash=h&type=email&next=%2Fen%2Fapp")).toBe(
      `${SITE}/en/sign-in?error=confirm_failed&next=%2Fen%2Fapp`,
    );
  });
});
