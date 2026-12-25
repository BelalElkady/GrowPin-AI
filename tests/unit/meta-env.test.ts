import { describe, expect, it } from "vitest";
import { metaAccess, metaUrl, readMetaEnv } from "@/lib/meta/env";

describe("readMetaEnv", () => {
  it("trims the app id and secret", () => {
    expect(readMetaEnv({ META_APP_ID: " 123 ", META_APP_SECRET: " s3cret " })).toEqual({
      appId: "123",
      appSecret: "s3cret",
      loginConfigId: null,
      fakeBaseUrl: null,
      testAgencies: null,
    });
  });

  it("reads the login configuration when there is one", () => {
    expect(readMetaEnv({ META_APP_ID: "1", META_APP_SECRET: "s", META_LOGIN_CONFIG_ID: " 99 " })?.loginConfigId).toBe("99");
    expect(readMetaEnv({ META_APP_ID: "1", META_APP_SECRET: "s", META_LOGIN_CONFIG_ID: " " })?.loginConfigId).toBeNull();
  });

  it("returns null unless both are set", () => {
    expect(readMetaEnv({})).toBeNull();
    expect(readMetaEnv({ META_APP_ID: "123" })).toBeNull();
    expect(readMetaEnv({ META_APP_SECRET: "s" })).toBeNull();
    expect(readMetaEnv({ META_APP_ID: "  ", META_APP_SECRET: "s" })).toBeNull();
    expect(readMetaEnv({ META_APP_ID: "123", META_APP_SECRET: "  " })).toBeNull();
  });

  it("honours META_FAKE_BASE_URL locally", () => {
    const env = readMetaEnv({ META_APP_ID: "1", META_APP_SECRET: "s", META_FAKE_BASE_URL: " http://127.0.0.1:4010/ " });
    expect(env?.fakeBaseUrl).toBe("http://127.0.0.1:4010");
  });

  it("ignores META_FAKE_BASE_URL on a production host", () => {
    const base = { META_APP_ID: "1", META_APP_SECRET: "s", META_FAKE_BASE_URL: "http://127.0.0.1:4010" };
    expect(readMetaEnv({ ...base, GROWPIN_PRODUCTION: "1" })?.fakeBaseUrl).toBeNull();
  });
});

describe("metaUrl", () => {
  const real = { appId: "1", appSecret: "s", loginConfigId: null, fakeBaseUrl: null, testAgencies: null };
  const fake = { appId: "1", appSecret: "s", loginConfigId: null, fakeBaseUrl: "http://127.0.0.1:4010", testAgencies: null };

  it("builds the real URL", () => {
    expect(metaUrl(real, "graph.facebook.com", "/v25.0/me")).toBe("https://graph.facebook.com/v25.0/me");
  });

  it("prefixes the host under the fake base URL", () => {
    expect(metaUrl(fake, "graph.facebook.com", "/v25.0/me")).toBe("http://127.0.0.1:4010/graph.facebook.com/v25.0/me");
    expect(metaUrl(fake, "www.facebook.com", "/dialog/oauth")).toBe(
      "http://127.0.0.1:4010/www.facebook.com/dialog/oauth",
    );
  });
});

describe("metaAccess", () => {
  const A = "11111111-1111-4111-8111-11111111111a";
  const B = "22222222-2222-4222-8222-222222222222";
  const env = (list?: string) => readMetaEnv({ META_APP_ID: "1", META_APP_SECRET: "s", META_TEST_AGENCIES: list });

  it("is off without Meta, and open to everyone without a list", () => {
    expect(metaAccess(null, A)).toBe("off");
    expect(metaAccess(env(), A)).toBe("open");
    expect(metaAccess(env("  "), A)).toBe("open");
  });

  it("is open to the agencies on the list, whatever the case and spaces, and pending for the rest", () => {
    const e = env(` ${A.toUpperCase()} , `);
    expect(metaAccess(e, A)).toBe("open");
    expect(metaAccess(e, B)).toBe("pending");
  });

  it("lets in nobody when the list holds no valid id", () => {
    for (const list of ["abc", ",", `${A}x`]) expect(metaAccess(env(list), A), list).toBe("pending");
  });
});
