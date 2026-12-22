import type { PostFile } from "./files";

// A file on a post is shown through a signed address. Pure, so the server that signs and the
// browser that shows them agree.

export const ADDRESS_SECONDS = 3600;
// An address this close to running out is replaced.
const MARGIN_MS = 5 * 60_000;

// The files as just read, each still under its earlier address while that one lasts: a new address
// would download the file again and restart a playing video. Ages are told by the server's clock
// (signedAt), so the browser's plays no part.
export function keepAddresses(earlier: PostFile[], read: PostFile[]): PostFile[] {
  const before = new Map(earlier.map((f) => [f.id, f]));
  return read.map((f) => {
    const old = before.get(f.id);
    const lasts = f.kind === "file" && old?.kind === "file" && old.url && f.signedAt - old.signedAt < ADDRESS_SECONDS * 1000 - MARGIN_MS;
    return lasts ? old : f;
  });
}
