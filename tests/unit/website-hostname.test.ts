import { describe, expect, it } from "vitest";
import { hostnameOf, labelWithHost } from "@/lib/website/hostname";

describe("labelWithHost", () => {
  it("shows the host only, never the path or query", () =>
    expect(labelWithHost("From website", "https://a.test/x?utm=1")).toBe("From website · a.test"));
  it("has no dangling separator without a host", () => {
    expect(labelWithHost("From website", "nonsense")).toBe("From website");
    expect(hostnameOf("")).toBe("");
  });
});
