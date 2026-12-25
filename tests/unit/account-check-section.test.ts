import { type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { AccountCheckSection, NoAccountConnected } from "@/components/reports/account-check-section";
import { type AccountCheck, linksOnly, noneConnected, reportChecks, sharedChecks } from "@/lib/reports/account-check";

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
  figures: [
    { key: "followers", value: 12480, period: "now" },
    { key: "viewers", value: null, period: "days_28" },
  ],
  missing: [],
  dropped: 0,
  tools: [],
};

type Props = Parameters<typeof AccountCheckSection>[0];
function render(locale: "ar" | "en", props: Partial<Props> = {}): string {
  const messages = locale === "ar" ? ar : en;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider as ComponentType<{ locale: string; messages: AbstractIntlMessages; timeZone: string }>,
      { locale, messages: { reports: messages.reports } as unknown as AbstractIntlMessages, timeZone: "UTC" },
      createElement(AccountCheckSection, { check, audience: "agency", ...props }),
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

describe("the starting figures", () => {
  const figure = (html: string, key: string) => new RegExp(`data-figure="${key}">(.*?)</div>`, "s").exec(html)?.[1] ?? "";

  it("show each number, and say who did not give one instead of 0", () => {
    const html = render("en");
    expect(figure(html, "followers")).toContain("12,480");
    expect(figure(html, "viewers")).toContain("Not given by Instagram");
    expect(figure(html, "viewers")).not.toMatch(/>0</);
    expect(figure(render("ar"), "viewers")).toContain("لم يوفّره");
  });

  it("are left out of a check from before there were any", () => {
    expect(render("en", { check: { ...check, figures: [] } })).not.toContain("report-account-check-figures");
  });
});

describe("a check that was skipped", () => {
  const skipped: AccountCheck = { ...check, platform: "facebook", status: "skipped", reason: "expired", figures: [], findings: [] };

  it("names its account beside others, and never reaches the client", () => {
    expect(render("en", { check: skipped, named: true })).toContain("Facebook: ");
    expect(render("en", { check: skipped })).not.toContain("Facebook: ");
    expect(render("en", { check: skipped, audience: "client" })).toBe("");
  });
});

describe("reading saved checks", () => {
  it("takes the finished ones in the order they are shown", () => {
    const facebook = { ...check, platform: "facebook" as const };
    const steps = [
      { stepKey: "check:facebook", status: "completed", data: facebook },
      { stepKey: "check:instagram", status: "completed", data: check },
      { stepKey: "check:account", status: "running", data: null },
      { stepKey: "qa", status: "completed", data: {} },
    ];
    expect(reportChecks(steps).map((c) => c.platform)).toEqual(["instagram", "facebook"]);
  });

  it("drops a shared one that cannot be read, and takes none from a database without them", () => {
    expect(sharedChecks([{ status: "checked" }, check]).map((c) => c.platform)).toEqual(["instagram"]);
    expect(sharedChecks(undefined)).toEqual([]);
    expect(sharedChecks(null)).toEqual([]);
  });
});

it("says nothing is connected only to an agency that can connect", () => {
  expect(noneConnected([], "open")).toBe(true);
  expect(noneConnected([], "pending")).toBe(false);
  expect(noneConnected([], "off")).toBe(false);
  for (const accounts of [["instagram"], null, undefined]) expect(noneConnected(accounts, "open")).toBe(false);
});

it("a plan with nothing connected links to where it is done", () => {
  const html = renderToStaticMarkup(
    createElement(
      NextIntlClientProvider as ComponentType<{ locale: string; messages: AbstractIntlMessages; timeZone: string }>,
      { locale: "en", messages: { reports: en.reports } as unknown as AbstractIntlMessages, timeZone: "UTC" },
      createElement(NoAccountConnected, { clientHref: "/en/x#client-accounts" }),
    ),
  );
  expect(html).toContain('href="/en/x#client-accounts"');
});

describe("linksOnly", () => {
  const calendar = { socialLinks: true, isCalendar: true, channels: ["instagram"], managers: undefined };
  const skipped = { ...check, status: "skipped" as const, reason: "no_account" as const };

  it("is a calendar or marketing plan given links, with no account read", () => {
    expect(linksOnly(calendar, [skipped])).toBe(true);
    expect(linksOnly({ ...calendar, channels: ["tiktok"] }, [])).toBe(true);
    expect(linksOnly({ ...calendar, isCalendar: false, managers: ["marketing"] }, [])).toBe(true);
  });

  it("is not one without links, one that read an account, a blog, or a plan without marketing", () => {
    expect(linksOnly({ ...calendar, socialLinks: false }, [])).toBe(false);
    expect(linksOnly(calendar, [skipped, check])).toBe(false);
    expect(linksOnly({ ...calendar, channels: ["blog"] }, [])).toBe(false);
    expect(linksOnly({ ...calendar, isCalendar: false, managers: ["sales"] }, [])).toBe(false);
  });
});
