import { describe, expect, it } from "vitest";
import { metaSecrets, metaUrl, readMetaEnv } from "@/lib/meta/env";

describe("readMetaEnv", () => {
  it("trims the app id and secret", () => {
    expect(readMetaEnv({ META_APP_ID: " 123 ", META_APP_SECRET: " s3cret " })).toEqual({
      appId: "123",
      appSecret: "s3cret",
      instagramAppId: "123",
      instagramAppSecret: "s3cret",
      fakeBaseUrl: null,
    });
  });

  it("uses the main app's id and secret for Instagram when META_INSTAGRAM_APP_ID and _SECRET are not set", () => {
    const env = readMetaEnv({ META_APP_ID: "1", META_APP_SECRET: "s", META_INSTAGRAM_APP_ID: "  ", META_INSTAGRAM_APP_SECRET: "" });
    expect(env).toMatchObject({ appId: "1", appSecret: "s", instagramAppId: "1", instagramAppSecret: "s" });
  });

  it("reads a separate Instagram app id and secret, and leaves the Facebook pair alone", () => {
    const env = readMetaEnv({ META_APP_ID: "1", META_APP_SECRET: "s", META_INSTAGRAM_APP_ID: " 2 ", META_INSTAGRAM_APP_SECRET: " t " });
    expect(env).toMatchObject({ appId: "1", appSecret: "s", instagramAppId: "2", instagramAppSecret: "t" });
  });

  it("still returns null without the main pair, even with an Instagram pair", () => {
    expect(readMetaEnv({ META_INSTAGRAM_APP_ID: "2", META_INSTAGRAM_APP_SECRET: "t" })).toBeNull();
  });

  it("lists every distinct secret a signed request may carry", () => {
    expect(metaSecrets(readMetaEnv({ META_APP_ID: "1", META_APP_SECRET: "s" })!)).toEqual(["s"]);
    expect(metaSecrets(readMetaEnv({ META_APP_ID: "1", META_APP_SECRET: "s", META_INSTAGRAM_APP_SECRET: "t" })!)).toEqual(["s", "t"]);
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
  const real = { appId: "1", appSecret: "s", instagramAppId: "1", instagramAppSecret: "s", fakeBaseUrl: null };
  const fake = { appId: "1", appSecret: "s", instagramAppId: "1", instagramAppSecret: "s", fakeBaseUrl: "http://127.0.0.1:4010" };

  it("builds the real URL", () => {
    expect(metaUrl(real, "graph.facebook.com", "/v25.0/me")).toBe("https://graph.facebook.com/v25.0/me");
  });

  it("prefixes the host under the fake base URL", () => {
    expect(metaUrl(fake, "graph.facebook.com", "/v25.0/me")).toBe("http://127.0.0.1:4010/graph.facebook.com/v25.0/me");
    expect(metaUrl(fake, "api.instagram.com", "/oauth/access_token")).toBe(
      "http://127.0.0.1:4010/api.instagram.com/oauth/access_token",
    );
  });
});
