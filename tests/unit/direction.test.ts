import { expect, it } from "vitest";
import { getDirection, textDirection } from "@/lib/i18n/direction";

it("maps locales to direction", () => {
  expect(getDirection("ar")).toBe("rtl");
  expect(getDirection("en")).toBe("ltr");
});

it("reads typed text's direction from its letters, not only its first one", () => {
  expect(textDirection("وكالة تسويق")).toBe("rtl");
  expect(textDirection("GrowPin وكالة تسويق رقمي")).toBe("rtl");
  expect(textDirection("Marketing agency")).toBe("ltr");
  expect(textDirection("Agency in القاهرة, Egypt, since 2019")).toBe("ltr");
});

it("leaves text with no letters to follow the page", () => {
  expect(textDirection("")).toBeUndefined();
  expect(textDirection(" 60% - 2026 ")).toBeUndefined();
  expect(textDirection("٢٠٢٦")).toBeUndefined();
});
