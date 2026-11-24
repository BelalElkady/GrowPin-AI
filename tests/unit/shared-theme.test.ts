import { describe, expect, it } from "vitest";
import { resolveSharedTheme } from "@/lib/share/theme";

describe("resolveSharedTheme", () => {
  it("uses what the visitor chose before", () => {
    expect(resolveSharedTheme("dark", false)).toBe("dark");
    expect(resolveSharedTheme("light", true)).toBe("light");
  });
  it("otherwise follows the device, and starts light when unsure", () => {
    expect(resolveSharedTheme(null, true)).toBe("dark");
    expect(resolveSharedTheme(null, false)).toBe("light");
    expect(resolveSharedTheme("purple", false)).toBe("light");
    expect(resolveSharedTheme("", true)).toBe("dark");
  });
});
