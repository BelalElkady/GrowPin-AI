import { type ComponentProps, type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { CalendarAccount } from "@/components/runs/calendar-account";
import type { ConnectedAccount } from "@/lib/clients/accounts";

const account = (platform: "instagram" | "facebook", status: "connected" | "expired" = "connected"): ConnectedAccount => ({
  id: platform,
  platform,
  handle: "niledental",
  displayName: null,
  status,
  tokenExpiresAt: null,
  connectedAt: "2026-12-25T00:00:00Z",
});

function render(props: Partial<ComponentProps<typeof CalendarAccount>>, locale: "en" | "ar" = "en"): string {
  const m = locale === "ar" ? ar : en;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider as ComponentType<{ locale: string; messages: AbstractIntlMessages; timeZone: string }>,
      { locale, messages: { runs: m.runs, accounts: m.accounts } as unknown as AbstractIntlMessages, timeZone: "UTC" },
      createElement(CalendarAccount, {
        agencyId: "a",
        clientId: "c",
        accounts: [],
        canConnect: true,
        configured: true,
        channel: "instagram",
        error: null,
        onConnect: () => {},
        ...props,
      }),
    ),
  );
}

describe("CalendarAccount", () => {
  it.each(["en", "ar"] as const)("offers to connect when there is no account (%s)", (locale) => {
    const html = render({}, locale);
    expect(html).toContain('data-state="none"');
    expect(html).toContain(`locale=${locale}&amp;from=calendar`);
  });

  it("names the account it will read, for the chosen channel only", () => {
    expect(render({ accounts: [account("instagram")] })).toContain("@niledental");
    expect(render({ accounts: [account("instagram")], channel: "facebook" })).toContain('data-state="none"');
  });

  it("asks to reconnect an account whose access has ended", () => {
    expect(render({ accounts: [account("instagram", "expired")] })).toContain(en.runs.calendar.account.reconnect);
  });

  it("explains a Page that has no Instagram account", () => {
    expect(render({ accounts: [account("facebook")] })).toContain("must be a business or creator account");
  });

  it("offers no sign-in without the Meta settings, and says so", () => {
    const html = render({ configured: false });
    expect(html).not.toContain("cal-account-connect");
    expect(html).toContain("cal-account-not-configured");
  });

  it("offers no sign-in to someone who may not connect", () => {
    expect(render({ canConnect: false })).not.toContain("cal-account-connect");
  });

  it("asks nothing for a blog, and says which accounts can be read for other channels", () => {
    expect(render({ channel: "blog" })).toBe("");
    expect(render({ channel: "tiktok" })).toContain("cal-account-unsupported");
  });
});
