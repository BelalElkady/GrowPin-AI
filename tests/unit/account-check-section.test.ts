import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { AccountCheckSection } from "@/components/reports/account-check-section";
import type { AccountCheck } from "@/lib/reports/account-check";

const check: AccountCheck = {
  status: "checked",
  reason: null,
  platform: "instagram",
  handle: "sahel_dental",
  readAt: "2026-12-15T10:00:00.000Z",
  summary: "Summary",
  findings: [{ text: "Reels lead", postIds: ["1"] }],
  postsPerWeek: 4.5,
  formats: [{ format: "REELS", posts: 4, medianEngagement: 120 }],
  missing: [],
  dropped: 0,
  tools: [],
};

function render(locale: "ar" | "en"): string {
  const messages = locale === "ar" ? ar : en;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider as ComponentType<{ locale: string; messages: AbstractIntlMessages; timeZone: string }>,
      { locale, messages: { reports: messages.reports } as unknown as AbstractIntlMessages, timeZone: "UTC" },
      createElement(AccountCheckSection, { check, audience: "agency" }),
    ),
  );
}

// The rate and format lines are sentences in the report's language: they follow the report's direction, and
// only the figures and the format name are isolated (a whole-sentence dir="ltr" reorders an Arabic sentence).
describe("AccountCheckSection in Arabic", () => {
  const html = render("ar");
  const line = (testId: string) => new RegExp(`<[a-z]+[^>]*data-testid="${testId}"[^>]*>(.*?)</(?:p|li|ul)>`, "s").exec(html)?.[1] ?? "";

  it("does not force a left-to-right base on the posting-rate sentence", () => {
    const rate = line("report-account-check-rate");
    expect(rate).toContain("منشورات");
    expect(rate).not.toMatch(/<bdi dir="ltr">[^<]*منشورات/);
    expect(rate).toContain('<bdi dir="ltr">30</bdi>');
    expect(rate).toContain('<bdi dir="ltr">4.5</bdi>');
  });

  it("isolates only the format name and the figures in a format line", () => {
    const formats = line("report-account-check-formats");
    expect(formats).not.toMatch(/<bdi dir="ltr">[^<]*منشورات/);
    expect(formats).toContain('<bdi dir="ltr">REELS</bdi>');
    expect(formats).toContain('<bdi dir="ltr">4</bdi>');
    expect(formats).toContain('<bdi dir="ltr">120</bdi>');
  });
});

describe("AccountCheckSection in English", () => {
  it("reads the same figures", () => {
    const html = render("en");
    expect(html).toContain("4.5 posts a week");
    expect(html).toContain("REELS");
  });
});
