import { describe, expect, it } from "vitest";
import { metaUrl, readMetaEnv } from "@/lib/meta/env";

describe("readMetaEnv", () => {
  it("trims the app id and secret", () => {
    expect(readMetaEnv({ META_APP_ID: " 123 ", META_APP_SECRET: " s3cret " })).toEqual({
      appId: "123",
      appSecret: "s3cret",
      loginConfigId: null,
      fakeBaseUrl: null,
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
    expect(readMetaEnv({ ...base, VERCEL: "1" })?.fakeBaseUrl).toBeNull();
  });
});

describe("metaUrl", () => {
  const real = { appId: "1", appSecret: "s", loginConfigId: null, fakeBaseUrl: null };
  const fake = { appId: "1", appSecret: "s", loginConfigId: null, fakeBaseUrl: "http://127.0.0.1:4010" };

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
