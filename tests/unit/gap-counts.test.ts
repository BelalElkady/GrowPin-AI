import { describe, expect, it } from "vitest";
import { countGapsChunked } from "@/lib/knowledge/gap-counts";

describe("countGapsChunked", () => {
  it("counts every client across several chunks", async () => {
    const ids = Array.from({ length: 7 }, (_, i) => `c${i}`);
    const calls: string[][] = [];
    const out = await countGapsChunked(
      ids,
      async (chunk) => {
        calls.push(chunk);
        // c0 has industry filled; everyone else has no facts
        return chunk.includes("c0")
          ? [
              {
                client_id: "c0",
                field: "industry",
                value: "x",
                source: "verified" as const,
              },
            ]
          : [];
      },
      3,
    );
    expect(calls.map((c) => c.length)).toEqual([3, 3, 1]);
    expect(out.size).toBe(7);
    expect(out.get("c0")).toBe(5);
    expect(out.get("c6")).toBe(6);
  });
});
