import type { MetaEnv } from "@/lib/meta/env";
import { verifySignedRequest } from "@/lib/meta/signed-request";
import type { RunStore } from "./types";

const MAX_DELETIONS_PER_RUN = 20;

export type UpkeepDeps = { store: RunStore; env: MetaEnv | null };

export type UpkeepResult = { deletions: number; invalid: number; choices: number };

// Housekeeping for connected accounts: clears Page choices nobody finished and honours Meta's data-deletion
// requests. Page tokens have no expiry date, so there is nothing to renew. One item failing never stops the
// others, and nothing here logs or throws a token or an app secret.
// `invalid` counts the requests whose signature could not be verified (the route and the
// database file only verified ones, so any here is a sign of a wrong secret, or was filed before the database had it).
export async function accountsUpkeep(deps: UpkeepDeps): Promise<UpkeepResult> {
  const { store, env } = deps;

  // Choices hold Page tokens that never expire: they go as soon as they lapse, with or without Meta set up.
  let choices = 0;
  try {
    choices = await store.clearExpiredChoices();
  } catch {
    // The next run tries again.
  }
  if (!env) return { deletions: 0, invalid: 0, choices };

  try {
    await store.setMetaSecret(env.appSecret);
  } catch {
    // The next run tries again. Until then the database files what it is given, and the check below decides.
  }

  let deletions = 0;
  let invalid = 0;
  for (const request of await store.claimMetaDeletions(MAX_DELETIONS_PER_RUN)) {
    try {
      const verified = verifySignedRequest(request.signedRequest, env.appSecret);
      deletions += await store.finishMetaDeletion(request.id, verified?.userId ?? null);
      if (!verified) invalid++;
    } catch {
      // Left pending: the next run tries it again.
    }
  }

  return { deletions, invalid, choices };
}
