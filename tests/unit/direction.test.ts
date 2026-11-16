import { expect, it } from "vitest";
import { getDirection } from "@/lib/i18n/direction";

it("maps locales to direction", () => {
  expect(getDirection("ar")).toBe("rtl");
  expect(getDirection("en")).toBe("ltr");
});
