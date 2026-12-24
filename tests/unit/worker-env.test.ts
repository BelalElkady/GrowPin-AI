import { describe, expect, it } from "vitest";
import { MissingEnvError } from "@/lib/env";
import { readHubspotUrl, readWorkerEnv } from "@/worker/env";

describe("readWorkerEnv", () => {
  it("reads the URL and the service key", () => {
    expect(readWorkerEnv({ SUPABASE_URL: " http://127.0.0.1:55321 ", SUPABASE_SERVICE_ROLE_KEY: " k " })).toEqual({
      supabaseUrl: "http://127.0.0.1:55321",
      serviceKey: "k",
    });
  });
  it("falls back to NEXT_PUBLIC_SUPABASE_URL", () => {
    expect(readWorkerEnv({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" }).supabaseUrl).toBe(
      "https://x.supabase.co",
    );
  });
  it("throws MissingEnvError when the key or the URL is missing", () => {
    expect(() => readWorkerEnv({ SUPABASE_URL: "http://127.0.0.1:55321" })).toThrow(MissingEnvError);
    expect(() => readWorkerEnv({ SUPABASE_URL: "http://a", SUPABASE_SERVICE_ROLE_KEY: "  " })).toThrow(MissingEnvError);
    expect(() => readWorkerEnv({ SUPABASE_SERVICE_ROLE_KEY: "k" })).toThrow(MissingEnvError);
  });
  it("never puts the key in the error message", () => {
    try {
      readWorkerEnv({ SUPABASE_SERVICE_ROLE_KEY: "sb_secret_abc" });
    } catch (e) {
      expect(String(e)).not.toContain("sb_secret_abc");
    }
  });
});

describe("readHubspotUrl", () => {
  it("takes a stand-in locally and never on a production host", () => {
    expect(readHubspotUrl({})).toBeUndefined();
    expect(readHubspotUrl({ HUBSPOT_FAKE_BASE_URL: "http://127.0.0.1:3997/hubspot/" })).toBe("http://127.0.0.1:3997/hubspot");
    expect(readHubspotUrl({ HUBSPOT_FAKE_BASE_URL: "http://127.0.0.1:3997", GROWPIN_PRODUCTION: "1" })).toBeUndefined();
  });
});
