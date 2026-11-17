import { describe, expect, it } from "vitest";
import { MissingEnvError, readPublicEnv } from "@/lib/env";

const full = {
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
  NEXT_PUBLIC_SITE_URL: "https://app.growpin.io/",
};

describe("readPublicEnv", () => {
  it("returns the values and strips a trailing slash from URLs", () => {
    expect(readPublicEnv({ ...full, NODE_ENV: "production" })).toEqual({
      supabaseUrl: "https://abc.supabase.co",
      supabaseAnonKey: "anon-key",
      siteUrl: "https://app.growpin.io",
    });
  });

  it.each(["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"] as const)(
    "throws naming %s when it is missing or blank",
    (name) => {
      for (const value of [undefined, "", "   "]) {
        const run = () =>
          readPublicEnv({ ...full, [name]: value, NODE_ENV: "development" });
        expect(run).toThrow(MissingEnvError);
        expect(run).toThrow(name);
      }
    },
  );

  it("requires NEXT_PUBLIC_SITE_URL in production", () => {
    const run = () =>
      readPublicEnv({ ...full, NEXT_PUBLIC_SITE_URL: undefined, NODE_ENV: "production" });
    expect(run).toThrow("NEXT_PUBLIC_SITE_URL");
  });

  it("defaults NEXT_PUBLIC_SITE_URL to localhost outside production", () => {
    for (const NODE_ENV of ["development", "test", undefined])
      expect(
        readPublicEnv({ ...full, NEXT_PUBLIC_SITE_URL: "", NODE_ENV }).siteUrl,
      ).toBe("http://localhost:3000");
  });

  it("rejects values that are not http(s) URLs", () => {
    expect(() =>
      readPublicEnv({ ...full, NEXT_PUBLIC_SITE_URL: "app.growpin.io", NODE_ENV: "production" }),
    ).toThrow("NEXT_PUBLIC_SITE_URL");
    expect(() =>
      readPublicEnv({ ...full, NEXT_PUBLIC_SUPABASE_URL: "ftp://x", NODE_ENV: "production" }),
    ).toThrow("NEXT_PUBLIC_SUPABASE_URL");
  });
});
