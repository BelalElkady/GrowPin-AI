import { isProductionHost } from "@/lib/env";

// The only place the Meta app credentials are read. Server-only: never import this from a client component.

export type MetaHost =
  | "www.instagram.com"
  | "api.instagram.com"
  | "graph.instagram.com"
  | "www.facebook.com"
  | "graph.facebook.com";

// `appId`/`appSecret` are the Meta app's (Facebook Login, the Graph API). Instagram Login ("Business Login for
// Instagram") may have an app id and secret of its own in the Meta dashboard: META_INSTAGRAM_APP_ID and
// META_INSTAGRAM_APP_SECRET, each defaulting to the main one when unset.
export type MetaEnv = { appId: string; appSecret: string; instagramAppId: string; instagramAppSecret: string; fakeBaseUrl: string | null };

// Pure. Null unless both the app id and the secret are set. `fakeBaseUrl` (a local stand-in for Meta) is for
// e2e only and is ignored on a production host.
export function readMetaEnv(source: Record<string, string | undefined>): MetaEnv | null {
  const appId = source.META_APP_ID?.trim();
  const appSecret = source.META_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  const fake = source.META_FAKE_BASE_URL?.trim().replace(/\/+$/, "");
  const instagramAppId = source.META_INSTAGRAM_APP_ID?.trim() || appId;
  const instagramAppSecret = source.META_INSTAGRAM_APP_SECRET?.trim() || appSecret;
  return { appId, appSecret, instagramAppId, instagramAppSecret, fakeBaseUrl: fake && !isProductionHost(source) ? fake : null };
}

// Every distinct secret a signed request (deauthorize, data deletion) may be signed with.
export function metaSecrets(env: MetaEnv): string[] {
  return [...new Set([env.appSecret, env.instagramAppSecret])];
}

export function metaUrl(env: MetaEnv, host: MetaHost, path: string): string {
  return env.fakeBaseUrl ? `${env.fakeBaseUrl}/${host}${path}` : `https://${host}${path}`;
}
