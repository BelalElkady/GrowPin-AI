import { describe, expect, it } from "vitest";
import { markNumbers, splitNumbers } from "@/lib/i18n/numbers";

const numbers = (s: string) => splitNumbers(s).filter((p) => p.number).map((p) => p.text);

describe("numbers inside Arabic text", () => {
  it("finds figures that must keep reading left to right", () => {
    expect(numbers("خلال 3-5 أيام")).toEqual(["3-5"]);
    expect(numbers("زيادة 20% - 30% في المبيعات")).toEqual(["20% - 30%"]);
    expect(numbers("ميزانية $6,000 شهريًا")).toEqual(["$6,000"]);
    expect(numbers("بتاريخ 2026-12-03 الساعة 14:30")).toEqual(["2026-12-03", "14:30"]);
    expect(numbers("٥٠٪ من العملاء")).toEqual(["٥٠٪"]);
    expect(numbers("وصلنا إلى 10K+ متابع و50 عميل")).toEqual(["10K+", "50"]);
    expect(numbers("نمو +25% ثم -3.5%")).toEqual(["+25%", "-3.5%"]);
  });

  it("leaves digits that belong to a Latin name alone", () => {
    expect(numbers("حملة B2B على GA4 بفيديو 3D")).toEqual([]);
  });

  it("splits without losing or adding a character", () => {
    const s = "الميزانية 6,000 جنيه، منها 40% للبحث (2-3 حملات).";
    expect(splitNumbers(s).map((p) => p.text).join("")).toBe(s);
  });

  it("marks figures with left-to-right marks only in Arabic text", () => {
    expect(markNumbers("خلال 3-5 أيام")).toBe("خلال ‎3-5‎ أيام");
    expect(markNumbers("In 3-5 days")).toBe("In 3-5 days");
    expect(markNumbers("")).toBe("");
  });
});
