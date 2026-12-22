import { describe, expect, it } from "vitest";
import { keepAddresses } from "@/lib/posts/file-addresses";
import type { PostFile } from "@/lib/posts/files";

const MINUTE = 60_000;
const file = (url: string | null, signedAt: number, id = "f1"): PostFile => ({ id, kind: "file", name: "a.png", url, mime: "image/png", sizeBytes: 1, signedAt });

describe("keepAddresses", () => {
  it("keeps the first address of a file while it still has time left", () => {
    expect(keepAddresses([file("first", 0)], [file("second", 54 * MINUTE)])).toEqual([file("first", 0)]);
  });

  it("takes the new one when the first is about to run out", () => {
    expect(keepAddresses([file("first", 0)], [file("second", 55 * MINUTE)])).toEqual([file("second", 55 * MINUTE)]);
  });

  it("keeps a good address when signing has just failed", () => {
    expect(keepAddresses([file("first", 0)], [file(null, MINUTE)])).toEqual([file("first", 0)]);
  });

  it("takes an address for a file that had none", () => {
    expect(keepAddresses([file(null, 0)], [file("second", MINUTE)])).toEqual([file("second", MINUTE)]);
  });

  it("follows the new list: files added and removed", () => {
    const link: PostFile = { id: "l1", kind: "link", name: "Raw", url: "https://drive.example.com/x" };
    expect(keepAddresses([file("gone", 0, "f0"), file("first", 0)], [file("second", MINUTE), link])).toEqual([file("first", 0), link]);
  });
});
