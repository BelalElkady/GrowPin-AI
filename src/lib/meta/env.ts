import { isProductionHost } from "@/lib/env";

// The only place the Meta app credentials are read. Server-only: never import this from a client component.

export type MetaHost = "www.facebook.com" | "graph.facebook.com";

// The Meta app's id and secret. `loginConfigId` is the id of its Facebook Login for Business configuration,
// which holds the permissions; without one the sign-in names them itself. `testAgencies` are the only agencies
// that may connect until Meta approves the app; null is everyone.
export type MetaEnv = { appId: string; appSecret: string; loginConfigId: string | null; fakeBaseUrl: string | null; testAgencies: string[] | null };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Pure. Null unless both the app id and the secret are set. `fakeBaseUrl` (a local stand-in for Meta) is for
// e2e only and is ignored on a production host.
export function readMetaEnv(source: Record<string, string | undefined>): MetaEnv | null {
  const appId = source.META_APP_ID?.trim();
  const appSecret = source.META_APP_SECRET?.trim();
  if (!appId || !appSecret) return null;
  const fake = source.META_FAKE_BASE_URL?.trim().replace(/\/+$/, "");
  const loginConfigId = source.META_LOGIN_CONFIG_ID?.trim() || null;
  const list = source.META_TEST_AGENCIES?.trim();
  // A list with a typing mistake lets in nobody it does not name, never everybody.
  const testAgencies = list ? list.split(",").map((id) => id.trim().toLowerCase()).filter((id) => UUID.test(id)) : null;
  return { appId, appSecret, loginConfigId, fakeBaseUrl: fake && !isProductionHost(source) ? fake : null, testAgencies };
}

export type MetaAccess = "off" | "pending" | "open";

/** Whether an agency can connect accounts: not set up, waiting for Meta's approval, or yes. */
export function metaAccess(env: MetaEnv | null, agencyId: string): MetaAccess {
  if (!env) return "off";
  return env.testAgencies === null || env.testAgencies.includes(agencyId.toLowerCase()) ? "open" : "pending";
}

export function metaUrl(env: MetaEnv, host: MetaHost, path: string): string {
  return env.fakeBaseUrl ? `${env.fakeBaseUrl}/${host}${path}` : `https://${host}${path}`;
}
