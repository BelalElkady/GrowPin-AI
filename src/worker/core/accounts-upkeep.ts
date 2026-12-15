import type { MetaEnv } from "@/lib/meta/env";
import { MetaError, refreshInstagramToken, type Fetch } from "@/lib/meta/oauth";
import { verifySignedRequest } from "@/lib/meta/signed-request";
import type { RunStore } from "./types";

const MAX_DELETIONS_PER_RUN = 20;

export type UpkeepDeps = { store: RunStore; env: MetaEnv | null; fetch: Fetch; now: () => Date };

// Housekeeping for connected accounts: honours Meta's data-deletion requests, then renews Instagram tokens
// that are close to expiry. One item failing never stops the others, and nothing here logs or throws a token
// or the app secret (a MetaError never carries the URL).
export async function accountsUpkeep(deps: UpkeepDeps): Promise<{ refreshed: number; expired: number; deletions: number }> {
  const { store, env } = deps;
  if (!env) return { refreshed: 0, expired: 0, deletions: 0 };

  // Deletions first: they are a promise to people, token refresh can wait a tick.
  let deletions = 0;
  for (const request of await store.claimMetaDeletions(MAX_DELETIONS_PER_RUN)) {
    try {
      const verified = verifySignedRequest(request.signedRequest, env.appSecret);
      deletions += await store.finishMetaDeletion(request.id, verified?.userId ?? null);
    } catch {
      // Left pending: the next run tries it again.
    }
  }

  let refreshed = 0;
  let expired = 0;
  for (const account of await store.accountsToRefresh()) {
    try {
      const fresh = await refreshInstagramToken(env, account.token, deps.fetch, deps.now());
      await store.updateAccountToken(account.id, fresh.token, fresh.expiresAt);
      refreshed++;
    } catch (e) {
      if (e instanceof MetaError && e.kind === "token") {
        try {
          await store.markAccountExpired(account.id);
          expired++;
        } catch {
          // Still connected in the database: the next run finds it again.
        }
      }
      // Any other failure (rate limit, Meta down): the token is still good, so it is tried again next run.
    }
  }
  return { refreshed, expired, deletions };
}
