import { isProductionHost } from "@/lib/env";

// The only place the Meta app credentials are read. Server-only: never import this from a client component.

export type MetaHost = "www.facebook.com" | "graph.facebook.com";

// The Meta app's id and secret. `loginConfigId` is the id of its Facebook Login for Business configuration,
// which holds the permissions; without one the sign-in names them itself.
export type MetaEnv = { appId: string; appSecret: string; loginConfigId: string | null; fakeBaseUrl: string | null };

// Pure. Null unless both the app id and the secret are set. `fakeBaseUrl` (a local stand-in for Meta) is for
// e2e only and is ignored on a production host.
export function readMetaEnv(source: Record<string, string | undefined>): MetaEnv | null {
  const appId = source.META_APP_ID?.trim();
  const appSecret = source.META_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  const fake = source.META_FAKE_BASE_URL?.trim().replace(/\/+$/, "");
  const loginConfigId = source.META_LOGIN_CONFIG_ID?.trim() || null;
  return { appId, appSecret, loginConfigId, fakeBaseUrl: fake && !isProductionHost(source) ? fake : null };
}

export function metaUrl(env: MetaEnv, host: MetaHost, path: string): string {
  return env.fakeBaseUrl ? `${env.fakeBaseUrl}/${host}${path}` : `https://${host}${path}`;
}
