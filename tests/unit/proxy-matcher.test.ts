import { describe, expect, it } from "vitest";
import { config } from "@/proxy";

// Next compiles a matcher source into a full-path anchored regex.
const re = new RegExp(`^${config.matcher[0]}$`);

describe("proxy matcher", () => {
  it.each(["/", "/en", "/ar/app/123", "/sign-in"])("matches %s", (p) =>
    expect(re.test(p)).toBe(true),
  );
  it.each([
    "/api/x",
    "/auth/callback",
    "/auth/confirm",
    "/_next/static/a.js",
    "/favicon.ico",
    "/robots.txt",
  ])("skips %s", (p) => expect(re.test(p)).toBe(false));
});
