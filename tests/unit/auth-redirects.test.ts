import { describe, expect, it } from "vitest";
import {
  buildConfirmRedirect,
  localeFromPath,
  parseAuthError,
  postAuthTarget,
  resolveAuthNext,
  signInErrorPath,
} from "@/lib/auth/redirects";

const SITE = "https://app.growpin.io";
const ORIGINS = [SITE];
const INVITE = "/ar/invite/11111111-2222-3333-4444-555555555555";

describe("buildConfirmRedirect", () => {
  it("wraps the sanitized next in the callback URL", () => {
    expect(buildConfirmRedirect(SITE, "ar", INVITE)).toBe(
      `${SITE}/auth/callback?next=${encodeURIComponent(INVITE)}`,
    );
  });
  it("falls back to the app home in the sign-up locale", () => {
    expect(buildConfirmRedirect(`${SITE}/`, "ar", undefined)).toBe(
      `${SITE}/auth/callback?next=%2Far%2Fapp`,
    );
    expect(buildConfirmRedirect(SITE, "en", "https://evil.com")).toBe(
      `${SITE}/auth/callback?next=%2Fen%2Fapp`,
    );
  });
});

describe("resolveAuthNext", () => {
  it("keeps same-site paths", () => {
    expect(resolveAuthNext(INVITE, ORIGINS)).toBe(INVITE);
  });
  it("accepts absolute URLs on an allowed origin", () => {
    expect(resolveAuthNext(`${SITE}${INVITE}`, ORIGINS)).toBe(INVITE);
  });
  it("unwraps the callback URL that Supabase passes as RedirectTo", () => {
    // what /auth/confirm receives: the template's next={{ .RedirectTo }}
    const redirectTo = buildConfirmRedirect(SITE, "ar", INVITE);
    expect(resolveAuthNext(redirectTo, ORIGINS)).toBe(INVITE);
    expect(
      resolveAuthNext(`/auth/callback?next=${encodeURIComponent(INVITE)}`, ORIGINS),
    ).toBe(INVITE);
  });
  it("rejects off-site, malformed and looping values", () => {
    for (const bad of [
      null,
      "",
      "https://evil.com/ar/app",
      "//evil.com",
      "javascript:alert(1)",
      "not a url",
      `${SITE}/auth/callback?next=https%3A%2F%2Fevil.com`,
      `${SITE}/auth/callback?next=%2F%2Fevil.com`,
      `${SITE}/auth/callback?next=${encodeURIComponent("/auth/confirm?next=/en/app")}`,
      // Supabase falls back to the bare Site URL when RedirectTo is not allowed
      SITE,
      "/",
    ])
      expect(resolveAuthNext(bad, ORIGINS)).toBeNull();
  });
});

describe("postAuthTarget", () => {
  it("uses next and its locale", () => {
    expect(postAuthTarget(INVITE, ORIGINS)).toEqual({
      next: INVITE,
      locale: "ar",
      path: INVITE,
    });
  });
  it("falls back to the locale found in next, not /en", () => {
    expect(postAuthTarget("/ar/app/xyz", ORIGINS).locale).toBe("ar");
    expect(postAuthTarget(`${SITE}/ar/app`, ORIGINS).path).toBe("/ar/app");
  });
  it("uses the fallback locale without a usable next", () => {
    expect(postAuthTarget(null, ORIGINS)).toEqual({
      next: null,
      locale: "en",
      path: "/en/app",
    });
    expect(postAuthTarget("https://evil.com", ORIGINS, "ar").path).toBe("/ar/app");
  });
});

describe("localeFromPath", () => {
  it("reads the first segment and defaults to en", () => {
    expect(localeFromPath("/ar/invite/x")).toBe("ar");
    expect(localeFromPath("/ar?x=1")).toBe("ar");
    expect(localeFromPath("/fr/app")).toBe("en");
    expect(localeFromPath(null)).toBe("en");
  });
});

describe("auth error codes", () => {
  it("whitelists known codes only", () => {
    expect(parseAuthError("confirm_failed")).toBe("confirm_failed");
    expect(parseAuthError("auth_failed")).toBe("auth_failed");
    expect(parseAuthError("<script>")).toBeNull();
    expect(parseAuthError(["confirm_failed"])).toBeNull();
    expect(parseAuthError(undefined)).toBeNull();
  });
  it("builds the sign-in error path with next", () => {
    expect(signInErrorPath("ar", "confirm_failed", INVITE)).toBe(
      `/ar/sign-in?error=confirm_failed&next=${encodeURIComponent(INVITE)}`,
    );
    expect(signInErrorPath("en", "auth_failed")).toBe("/en/sign-in?error=auth_failed");
  });
});
