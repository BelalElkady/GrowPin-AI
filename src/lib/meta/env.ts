import { isProductionHost } from "@/lib/env";

// The only place the Meta app credentials are read. Server-only: never import this from a client component.

export type MetaHost =
  | "www.instagram.com"
  | "api.instagram.com"
  | "graph.instagram.com"
  | "www.facebook.com"
  | "graph.facebook.com";

export type MetaEnv = { appId: string; appSecret: string; fakeBaseUrl: string | null };

// Pure. Null unless both the app id and the secret are set. `fakeBaseUrl` (a local stand-in for Meta) is for
// e2e only and is ignored on a production host.
export function readMetaEnv(source: Record<string, string | undefined>): MetaEnv | null {
  const appId = source.META_APP_ID?.trim();
  const appSecret = source.META_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  const fake = source.META_FAKE_BASE_URL?.trim().replace(/\/+$/, "");
  return { appId, appSecret, fakeBaseUrl: fake && !isProductionHost(source) ? fake : null };
}

export function metaUrl(env: MetaEnv, host: MetaHost, path: string): string {
  return env.fakeBaseUrl ? `${env.fakeBaseUrl}/${host}${path}` : `https://${host}${path}`;
}
