import { describe, expect, it } from "vitest";
import { badgeText } from "@/lib/notifications/format";

describe("badgeText", () => {
  it("shows nothing for no unread notifications", () => {
    expect(badgeText(0)).toBe("");
    expect(badgeText(-3)).toBe("");
  });
  it("shows the count, capped at 99+", () => {
    expect(badgeText(1)).toBe("1");
    expect(badgeText(99)).toBe("99");
    expect(badgeText(100)).toBe("99+");
    expect(badgeText(5000)).toBe("99+");
  });
});
