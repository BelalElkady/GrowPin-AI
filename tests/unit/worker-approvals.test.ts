import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { approvalUpkeep, type ApprovalStore, type PreviewJob, type PreviewResult, runApprovalPreviews } from "@/worker/approvals/job";
import { createApprovalStore } from "@/worker/approvals/store";

const LINK = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-1111-4111-8111-111111111111";
const B = "bbbbbbbb-2222-4222-8222-222222222222";
const EXPIRES = "2027-01-05T10:00:00.123456+00:00";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1]);
const PDF = new TextEncoder().encode("%PDF-1.7\n%some pdf");
const WORDS = new TextEncoder().encode("these are only some words");

const job = (o: Partial<PreviewJob> = {}): PreviewJob => ({
  linkId: LINK,
  leaseToken: "lease-secret-token",
  attempt: 1,
  expiresAt: EXPIRES,
  files: [
    { id: A, path: "agency/client/client-name-design.png" },
    { id: B, path: "agency/client/offer.pdf" },
  ],
  ...o,
});

// A store that records every call, in order.
function fakeStore(o: { job?: PreviewJob | null; bytes?: Record<string, Uint8Array>; cleanup?: string[] } = {}) {
  const calls: string[] = [];
  const written = new Map<string, { bytes: Uint8Array; mime: string }>();
  const finished: PreviewResult[][] = [];
  const failed: boolean[] = [];
  const bytes = o.bytes ?? { "agency/client/client-name-design.png": PNG, "agency/client/offer.pdf": PDF };
  let next = o.job === undefined ? job() : o.job;
  const store: ApprovalStore = {
    async claim(seconds) {
      calls.push(`claim ${seconds}`);
      const j = next;
      next = null;
      return j;
    },
    async renew(_job, seconds) {
      calls.push(`renew ${seconds}`);
      return true;
    },
    async read(path) {
      calls.push(`read ${path}`);
      return bytes[path]!;
    },
    async write(path, b, mime) {
      calls.push(`write ${path} ${mime}`);
      written.set(path, { bytes: b, mime });
    },
    async sign(path, expiresAt) {
      calls.push(`sign ${path} ${expiresAt}`);
      return `/storage/v1/object/sign/approval-previews/${path}?token=signed-secret`;
    },
    async finish(_job, files) {
      calls.push("finish");
      finished.push(files);
      return true;
    },
    async fail(_job, retry) {
      calls.push(`fail ${retry}`);
      failed.push(retry);
    },
    async removeLinkFiles(linkId) {
      calls.push(`remove ${linkId}`);
    },
    async claimCleanup(limit) {
      calls.push(`claimCleanup ${limit}`);
      return o.cleanup ?? [];
    },
    async finishCleanup(linkId) {
      calls.push(`finishCleanup ${linkId}`);
    },
    async expire() {
      calls.push("expire");
      return 2;
    },
    async removeOrphans() {
      calls.push("orphans");
      return 3;
    },
  };
  return { store, calls, written, finished, failed, requeue: (j: PreviewJob) => (next = j) };
}

const A_PATH = `${LINK}/${A}.png`;
const B_PATH = `${LINK}/${B}.pdf`;

describe("runApprovalPreviews", () => {
  it("does nothing when no link waits", async () => {
    const f = fakeStore({ job: null });
    expect(await runApprovalPreviews({ store: f.store })).toBe("none");
    expect(f.calls).toEqual(["claim 300"]);
  });

  it("copies the files one at a time, renewing the lease before each, then finishes", async () => {
    const f = fakeStore();
    expect(await runApprovalPreviews({ store: f.store })).toBe("ready");
    expect(f.calls).toEqual([
      "claim 300",
      "renew 300",
      "read agency/client/client-name-design.png",
      `write ${A_PATH} image/png`,
      `sign ${A_PATH} ${EXPIRES}`,
      "renew 300",
      "read agency/client/offer.pdf",
      `write ${B_PATH} application/pdf`,
      `sign ${B_PATH} ${EXPIRES}`,
      "finish",
    ]);
    expect(f.finished[0]).toEqual([
      { fileId: A, path: A_PATH, signedPath: `/storage/v1/object/sign/approval-previews/${A_PATH}?token=signed-secret` },
      { fileId: B, path: B_PATH, signedPath: `/storage/v1/object/sign/approval-previews/${B_PATH}?token=signed-secret` },
    ]);
  });

  it("takes the type from the bytes, not from the name the file was uploaded under", async () => {
    const f = fakeStore({ job: job({ files: [{ id: A, path: "agency/client/x.pdf" }] }), bytes: { "agency/client/x.pdf": PNG } });
    expect(await runApprovalPreviews({ store: f.store })).toBe("ready");
    expect([...f.written]).toEqual([[A_PATH, { bytes: PNG, mime: "image/png" }]]);
  });

  it("fails at once, with no retry, when the bytes are of no allowed type", async () => {
    const f = fakeStore({ bytes: { "agency/client/client-name-design.png": WORDS, "agency/client/offer.pdf": PDF } });
    expect(await runApprovalPreviews({ store: f.store })).toBe("failed");
    expect(f.failed).toEqual([false]);
    expect(f.written.size).toBe(0);
    expect(f.calls.filter((c) => c.startsWith("read"))).toHaveLength(1);
    expect(f.calls).not.toContain("finish");
  });

  it.each([
    [1, "retry", true],
    [2, "retry", true],
    [3, "failed", false],
  ] as const)("after a read error on attempt %i the result is %s", async (attempt, outcome, retry) => {
    const f = fakeStore({ job: job({ attempt }) });
    f.store.read = async () => {
      throw new Error("storage down");
    };
    expect(await runApprovalPreviews({ store: f.store })).toBe(outcome);
    expect(f.failed).toEqual([retry]);
  });

  it("retries when finishing throws", async () => {
    const f = fakeStore();
    f.store.finish = async () => {
      throw new Error("GP:invalid_input");
    };
    expect(await runApprovalPreviews({ store: f.store })).toBe("retry");
    expect(f.failed).toEqual([true]);
  });

  // Another worker may hold the link now, and its copies have the same paths.
  it("stops when the lease is lost on renewal: no copy is removed and nothing more is written", async () => {
    const f = fakeStore();
    let held = true;
    f.store.renew = async () => {
      f.calls.push("renew");
      const r = held;
      held = false;
      return r;
    };
    expect(await runApprovalPreviews({ store: f.store })).toBe("lost");
    expect(f.calls.slice(f.calls.lastIndexOf("renew"))).toEqual(["renew", "fail false"]);
    expect(f.written.size).toBe(1);
    expect(f.calls.some((c) => c.startsWith("remove") || c === "finish")).toBe(false);
  });

  it("removes no copy when finishing finds the lease gone", async () => {
    const f = fakeStore();
    f.store.finish = async () => (f.calls.push("finish"), false);
    expect(await runApprovalPreviews({ store: f.store })).toBe("lost");
    expect(f.calls.slice(f.calls.indexOf("finish"))).toEqual(["finish", "fail false"]);
    expect(f.calls.some((c) => c.startsWith("remove"))).toBe(false);
  });

  it("is still lost when giving the lease back fails", async () => {
    const f = fakeStore();
    f.store.renew = async () => false;
    let fails = 0;
    f.store.fail = async () => {
      fails++;
      throw new Error("db down");
    };
    expect(await runApprovalPreviews({ store: f.store })).toBe("lost");
    expect(fails).toBe(1);
  });

  it("writes the same paths again after a crash, and finishes", async () => {
    const f = fakeStore();
    f.store.finish = async () => {
      throw new Error("crash");
    };
    await runApprovalPreviews({ store: f.store });
    const first = [...f.written.keys()];
    f.requeue(job({ attempt: 2, leaseToken: "second" }));
    f.store.finish = async () => true;
    f.calls.length = 0;
    expect(await runApprovalPreviews({ store: f.store })).toBe("ready");
    expect(f.calls.filter((c) => c.startsWith("write")).map((c) => c.split(" ")[1])).toEqual(first);
  });

  it("never logs a signed address, a token, a path or what an error says", async () => {
    const lines: string[] = [];
    const log = (l: string) => lines.push(l);
    await runApprovalPreviews({ store: fakeStore().store, log });
    await runApprovalPreviews({ store: fakeStore({ bytes: { "agency/client/client-name-design.png": WORDS } }).store, log });
    for (const broken of ["read", "sign", "finish"] as const) {
      const f = fakeStore();
      f.store[broken] = async () => {
        throw new TypeError("signed-secret agency/client/client-name-design.png lease-secret-token");
      };
      await runApprovalPreviews({ store: f.store, log });
    }
    const lost = fakeStore();
    lost.store.finish = async () => false;
    await runApprovalPreviews({ store: lost.store, log });
    const out = lines.join("\n");
    expect(out).toContain(LINK);
    expect(out).toContain("TypeError");
    expect(out).not.toMatch(/secret|client-name|offer|\.png|\.pdf|token=|storage\/v1/);
  });
});

describe("approvalUpkeep", () => {
  const two = [LINK, B];

  it("expires, clears ended links 5 at a time and sweeps orphans", async () => {
    const f = fakeStore({ cleanup: two });
    expect(await approvalUpkeep({ store: f.store })).toEqual({ expired: 2, cleaned: 2, orphans: 3 });
    expect(f.calls).toEqual(["expire", "claimCleanup 5", `remove ${LINK}`, `finishCleanup ${LINK}`, `remove ${B}`, `finishCleanup ${B}`, "orphans"]);
  });

  it("goes on to the next link when one cannot be cleared, and leaves that one unfinished", async () => {
    const f = fakeStore({ cleanup: two });
    const lines: string[] = [];
    f.store.removeLinkFiles = async (id) => {
      f.calls.push(`remove ${id}`);
      if (id === LINK) throw new TypeError("secret path");
    };
    expect((await approvalUpkeep({ store: f.store, log: (l) => lines.push(l) })).cleaned).toBe(1);
    expect(f.calls).not.toContain(`finishCleanup ${LINK}`);
    expect(f.calls).toContain(`finishCleanup ${B}`);
    expect(lines.join("\n")).toContain("TypeError");
    expect(lines.join("\n")).not.toContain("secret");
  });

  it.each(["expire", "claimCleanup", "removeOrphans"] as const)("does the other jobs when %s fails", async (name) => {
    const f = fakeStore({ cleanup: [LINK] });
    f.store[name] = async () => {
      throw new Error("down");
    };
    const r = await approvalUpkeep({ store: f.store });
    expect(r).toEqual({ expired: name === "expire" ? 0 : 2, cleaned: name === "claimCleanup" ? 0 : 1, orphans: name === "removeOrphans" ? 0 : 3 });
  });
});

// The store against a stand-in for the Supabase client. It runs against real Storage in
// e2e/approval-previews.spec.ts.
describe("approval store", () => {
  const env = { supabaseUrl: "http://127.0.0.1:55321", serviceKey: "key" };

  function fakeClient(objects: Record<string, string[]> = {}) {
    const removed: { bucket: string; paths: string[] }[] = [];
    const signed: number[] = [];
    const uploads: unknown[] = [];
    const orphans: { bucket: string; path: string }[] = [];
    const broken = new Set<string>();
    const db = {
      rpc: async () => ({ data: orphans, error: null }),
      storage: {
        from: (bucket: string) => ({
          // At most `limit` entries, as Storage answers; a deeper path shows as a folder (id null).
          async list(folder: string, o: { limit: number }) {
            const under = (objects[bucket] ?? []).filter((p) => p.startsWith(`${folder}/`)).map((p) => p.slice(folder.length + 1));
            const names = [...new Set(under.map((p) => p.split("/")[0]!))];
            return { data: names.slice(0, o.limit).map((name) => ({ name, id: under.includes(name) ? name : null })), error: null };
          },
          async remove(paths: string[]) {
            if (broken.has(bucket)) return { data: null, error: { message: "no" } };
            removed.push({ bucket, paths });
            objects[bucket] = (objects[bucket] ?? []).filter((p) => !paths.includes(p));
            return { data: paths.map((name) => ({ name })), error: null };
          },
          async createSignedUrl(path: string, seconds: number) {
            signed.push(seconds);
            return { data: { signedUrl: `http://kong:8000/storage/v1/object/sign/${bucket}/${path}?token=t` }, error: null };
          },
          async upload(path: string, _bytes: Uint8Array, o: unknown) {
            uploads.push([bucket, path, o]);
            return { error: null };
          },
        }),
      },
    };
    return { store: createApprovalStore(env, db as unknown as SupabaseClient), removed, signed, uploads, orphans, broken, objects };
  }

  it("removes everything under a link's folder, more than one list page and nested too, and nothing else", async () => {
    const mine = [...Array.from({ length: 250 }, (_, i) => `${LINK}/${i}.png`), `${LINK}/deeper/x.png`];
    const f = fakeClient({ "approval-previews": [...mine, `${B}/keep.png`] });
    await f.store.removeLinkFiles(LINK);
    expect(f.objects["approval-previews"]).toEqual([`${B}/keep.png`]);
  });

  it("never lists anything but a link's folder", async () => {
    const f = fakeClient({ "approval-previews": [`${LINK}/a.png`] });
    for (const bad of ["", "/", "..", `${LINK}/..`]) await expect(f.store.removeLinkFiles(bad)).rejects.toThrow();
    expect(f.removed).toEqual([]);
  });

  it("signs until the link expires and returns the path and query only", async () => {
    vi.useFakeTimers({ now: new Date("2027-01-05T09:00:00Z") });
    try {
      const f = fakeClient();
      expect(await f.store.sign(A_PATH, EXPIRES)).toBe(`/storage/v1/object/sign/approval-previews/${A_PATH}?token=t`);
      await f.store.sign(A_PATH, "2027-01-05T08:00:00Z");
      expect(f.signed).toEqual([3601, 1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stores a copy in the preview bucket under the given type, over any earlier one", async () => {
    const f = fakeClient();
    await f.store.write(A_PATH, PNG, "image/png");
    expect(f.uploads).toEqual([["approval-previews", A_PATH, { contentType: "image/png", upsert: true }]]);
  });

  it("removes orphans bucket by bucket, one failing bucket not stopping the other", async () => {
    const f = fakeClient();
    f.orphans.push({ bucket: "work-files", path: "a/1" }, { bucket: "approval-previews", path: "b/2" }, { bucket: "work-files", path: "a/3" });
    expect(await f.store.removeOrphans(500)).toBe(3);
    expect(f.removed).toEqual([
      { bucket: "work-files", paths: ["a/1", "a/3"] },
      { bucket: "approval-previews", paths: ["b/2"] },
    ]);
    f.removed.length = 0;
    f.broken.add("work-files");
    await expect(f.store.removeOrphans(500)).rejects.toThrow();
    expect(f.removed).toEqual([{ bucket: "approval-previews", paths: ["b/2"] }]);
  });
});
