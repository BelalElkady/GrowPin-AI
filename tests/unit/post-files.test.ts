import { beforeEach, describe, expect, it, vi } from "vitest";
import { listPostFiles } from "@/lib/posts/files";

const db = vi.hoisted(() => ({
  rows: { data: [] as unknown[] | null, error: null as unknown },
  signed: { data: [] as unknown[] | null, error: null as unknown },
}));

vi.mock("@/lib/supabase/server", () => {
  const query = { select: () => query, eq: () => query, is: () => query, order: async () => db.rows };
  return { createSupabaseServerClient: async () => ({ from: () => query, storage: { from: () => ({ createSignedUrls: async () => db.signed }) } }) };
});

const PATH = "agency/client/secret-object.png";
const file = { id: "f1", kind: "file", name: "a.png", storage_path: PATH, mime: "image/png", size_bytes: 10, url: null };
const link = { id: "l1", kind: "link", name: "Raw", storage_path: null, mime: null, size_bytes: null, url: "https://drive.example.com/x" };

beforeEach(() => {
  db.rows = { data: [file, link], error: null };
  db.signed = { data: [{ path: PATH, signedUrl: "https://storage.example/signed?token=t", error: null }], error: null };
});

describe("listPostFiles", () => {
  it("signs an address for each file and says when it was asked for", async () => {
    const before = Date.now();
    const [a, b] = await listPostFiles("p1");
    expect(a).toMatchObject({ kind: "file", url: "https://storage.example/signed?token=t", mime: "image/png", sizeBytes: 10 });
    expect(a.kind === "file" && a.signedAt).toBeGreaterThanOrEqual(before);
    expect(b).toMatchObject({ kind: "link", url: "https://drive.example.com/x" });
  });

  it("lists the files without addresses when signing fails, and logs no address", async () => {
    db.signed = { data: null, error: { name: "StorageApiError", message: `no access to ${PATH}` } };
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const [a, b] = await listPostFiles("p1");
    expect(a).toMatchObject({ kind: "file", name: "a.png", url: null });
    expect(b.url).toBe("https://drive.example.com/x");
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret-object");
    log.mockRestore();
  });

  it("throws when the files themselves cannot be read", async () => {
    db.rows = { data: null, error: new Error("down") };
    await expect(listPostFiles("p1")).rejects.toThrow("down");
  });
});
