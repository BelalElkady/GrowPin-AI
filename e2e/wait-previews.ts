// Test only: waits for one link's files to settle. The local runner works through the whole queue,
// but another process may have claimed the link a test named, so what a run reports about its own
// claims is not enough: the link itself is read until it has settled.

export type PreviewRow = { status: string; ended: boolean; cleared: boolean; delayed: boolean };

// Where the link's files stand, or null while they are still to change.
function settled(r: PreviewRow): string | null {
  // An ended link is done with once its copies are gone.
  if (r.ended) return r.cleared ? r.status : null;
  if (r.status === "ready" || r.status === "failed") return r.status;
  // A failed attempt waiting for its retry: the test is not made to sit the wait out.
  return r.status === "queued" && r.delayed ? "retry" : null;
}

export function waitForPreview(o: { drain: () => void; read: () => PreviewRow | null; timeoutMs?: number; pauseMs?: number }): string {
  const timeoutMs = o.timeoutMs ?? 60_000;
  const until = Date.now() + timeoutMs;
  for (;;) {
    o.drain();
    const row = o.read();
    if (!row) throw new Error("previews: no such link");
    const state = settled(row);
    if (state) return state;
    if (Date.now() >= until)
      throw new Error(`previews: the link did not settle: ${row.ended ? "ended, not yet cleared" : `still ${row.status}`} after ${timeoutMs / 1000} s`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, o.pauseMs ?? 500);
  }
}
