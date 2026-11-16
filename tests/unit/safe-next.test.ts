import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/auth/safe-next";

describe("safeNextPath", () => {
  it("keeps same-site absolute paths", () => {
    expect(safeNextPath("/en/app/123", "/en/app")).toBe("/en/app/123");
    expect(safeNextPath("/en/app?x=1", "/en/app")).toBe("/en/app?x=1");
  });
  it("falls back for anything else", () => {
    for (const bad of [
      "https://evil.com",
      "//evil.com",
      "/\\evil.com",
      "javascript:alert(1)",
      "",
      null,
      undefined,
      "en/app",
      "/%2F%2Fevil.com",
      "/%2f%2fevil.com",
      "/%5Cevil.com",
      "/%E0%A4%A",
      "/\tevil.com",
    ])
      expect(safeNextPath(bad as string, "/en/app")).toBe("/en/app");
  });
});
