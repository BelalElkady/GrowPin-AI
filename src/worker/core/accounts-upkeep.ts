import { metaSecrets, type MetaEnv } from "@/lib/meta/env";
import { MetaError, refreshInstagramToken, type Fetch } from "@/lib/meta/oauth";
import { verifySignedRequest } from "@/lib/meta/signed-request";
import type { RunStore } from "./types";

const MAX_DELETIONS_PER_RUN = 20;

export type UpkeepDeps = { store: RunStore; env: MetaEnv | null; fetch: Fetch; now: () => Date };

export type UpkeepResult = { refreshed: number; expired: number; deletions: number; invalid: number; choices: number };

// Housekeeping for connected accounts: clears Page choices nobody finished, honours Meta's data-deletion
// requests, then renews Instagram tokens that are close to expiry. One item failing never stops the others,
// and nothing here logs or throws a token or an app secret (a MetaError never carries the URL).
// `invalid` counts the requests whose signature could not be verified (the route files only verified ones, so
// any here is a sign of a wrong secret or of something filed around the route).
export async function accountsUpkeep(deps: UpkeepDeps): Promise<UpkeepResult> {
  const { store, env } = deps;

  // Choices hold Page tokens that never expire: they go as soon as they lapse, with or without Meta set up.
  let choices = 0;
  try {
    choices = await store.clearExpiredChoices();
  } catch {
    // The next run tries again.
  }
  if (!env) return { refreshed: 0, expired: 0, deletions: 0, invalid: 0, choices };

  // Deletions first: they are a promise to people, token refresh can wait a tick.
  let deletions = 0;
  let invalid = 0;
  const secrets = metaSecrets(env);
  for (const request of await store.claimMetaDeletions(MAX_DELETIONS_PER_RUN)) {
    try {
      const verified = verifySignedRequest(request.signedRequest, secrets);
      deletions += await store.finishMetaDeletion(request.id, verified?.userId ?? null);
      if (!verified) invalid++;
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
  return { refreshed, expired, deletions, invalid, choices };
}
