export type DispatchResult = { ok: true } | { ok: false; error: "not_configured" | "dispatch_failed" };

// Placeholder until the Trigger.dev dispatcher lands: the digest stays pending.
export async function dispatchDigest(digestId: string): Promise<DispatchResult> {
  void digestId;
  return { ok: true };
}
