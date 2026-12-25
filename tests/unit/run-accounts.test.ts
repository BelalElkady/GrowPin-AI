import { type ComponentProps, type ComponentType, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type AbstractIntlMessages, NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import type { ConnectedAccount } from "@/lib/clients/accounts";
import { accountsDoneHref, connectErrorOf } from "@/lib/meta/links";
import { toDraft } from "@/lib/knowledge/drafts";
import { fieldByKey } from "@/lib/knowledge/fields";
import { calendarPlatforms, readsAccounts } from "@/lib/runs/reads-accounts";

vi.mock("@/i18n/navigation", () => ({ Link: "a", useRouter: () => ({ refresh: () => {} }) }));
import { RunAccounts } from "@/components/runs/run-accounts";

const account = (platform: "instagram" | "facebook", status: "connected" | "expired" = "connected"): ConnectedAccount => ({
  id: platform,
  platform,
  handle: "niledental",
  displayName: null,
  status,
  tokenExpiresAt: null,
  connectedAt: "2026-12-25T00:00:00Z",
});

function render(props: Partial<ComponentProps<typeof RunAccounts>>, locale: "en" | "ar" = "en"): string {
  const m = locale === "ar" ? ar : en;
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider as ComponentType<{ locale: string; messages: AbstractIntlMessages; timeZone: string }>,
      { locale, messages: { runs: m.runs, accounts: m.accounts, errors: m.errors } as unknown as AbstractIntlMessages, timeZone: "UTC" },
      createElement(RunAccounts, {
        agencyId: "a",
        clientId: "c",
        accounts: [],
        canConnect: true,
        access: "open",
        platforms: ["instagram", "facebook"],
        error: null,
        ...props,
      }),
    ),
  );
}

describe("RunAccounts", () => {
  it.each(["en", "ar"] as const)("offers to connect, in a new tab, and says it is optional (%s)", (locale) => {
    const html = render({}, locale);
    expect(html).toContain('data-state="none"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain(`locale=${locale}`);
    expect(html).toContain("run-accounts-optional");
  });

  it("names the accounts it will read, of the platforms the work reads", () => {
    expect(render({ accounts: [account("instagram"), account("facebook")] }).match(/data-testid="run-account"/g)).toHaveLength(2);
    expect(render({ accounts: [account("instagram")], platforms: ["facebook"] })).toContain('data-state="none"');
  });

  it("asks to reconnect when access has ended, and explains a Page without Instagram", () => {
    expect(render({ accounts: [account("instagram", "expired")] })).toContain('data-state="expired"');
    expect(render({ accounts: [account("facebook")] })).toContain("must be a business or creator account");
  });

  it("offers no sign-in where it would fail, and says why", () => {
    expect(render({ canConnect: false })).not.toContain("run-accounts-connect");
    for (const access of ["off", "pending"] as const) expect(render({ access })).not.toContain("run-accounts-connect");
    expect(render({ access: "off" })).toContain(en.accounts.notConfigured);
    expect(render({ access: "pending" })).toContain(en.accounts.notAvailableYet);
  });
});

describe("links only", () => {
  const links = { draft: toDraft(fieldByKey("social_profiles")!, undefined), error: undefined, pending: false, onChange: () => {} };

  it.each(["en", "ar"] as const)("is offered beside connecting, and warns when chosen (%s)", (locale) => {
    const connect = render({ links }, locale);
    expect(connect).toContain("run-social-mode-links");
    expect(connect).toContain("run-accounts-connect");
    expect(connect).not.toContain("run-social-warning");
    const only = render({ links, mode: "links" }, locale);
    expect(only).toContain("run-social-links");
    expect(only).toContain("run-social-warning");
    expect(only).not.toContain("run-accounts-connect");
  });

  it("is the only way where connecting is not possible, and is gone once connected", () => {
    const pending = render({ links, access: "pending" });
    expect(pending).toContain("run-social-warning");
    expect(pending).not.toContain("run-social-mode-links");
    expect(render({ links, mode: "links", accounts: [account("instagram")] })).not.toContain("run-social");
  });
});

describe("readsAccounts", () => {
  const type = (coreAgents: string[], optionalAgents: string[] = [], managers: string[] = []) => ({ key: "x", coreAgents, optionalAgents, managers });
  const active = ["strategy", "paid_media", "creative", "sales_planner", "commercial", "b2b_sales"];

  it("is yes when Marketing takes part", () => {
    expect(readsAccounts(type(["paid_media", "creative"]), [], null, active)).toBe("yes");
    expect(readsAccounts(type([], [], ["marketing"]), [], null, active)).toBe("yes");
  });

  it("follows the team and the extras asked for", () => {
    const kit = type([], ["b2b_sales", "creative"], ["sales"]);
    expect(readsAccounts(kit, [], null, active)).toBe("yes");
    expect(readsAccounts(kit, [], ["b2b_sales"], active)).toBe("no");
    expect(readsAccounts(type(["sales_planner", "commercial"]), [], null, active)).toBe("no");
    expect(readsAccounts(type(["sales_planner", "commercial"]), ["creative"], null, active)).toBe("yes");
  });

  it("is maybe for a brief that names nobody", () => {
    expect(readsAccounts(type([]), [], null, active)).toBe("maybe");
  });

  it("gives a calendar the account of its channel", () => {
    expect(calendarPlatforms("facebook")).toEqual(["facebook"]);
    expect(calendarPlatforms("tiktok")).toEqual([]);
    expect(calendarPlatforms(null)).toEqual([]);
  });
});

describe("the sign-in's last page", () => {
  it("is given only known errors", () => {
    expect(accountsDoneHref("a", "c", "denied")).toBe("/app/a/projects/c/accounts/done?error=denied");
    expect(connectErrorOf("denied")).toBe("denied");
    expect(connectErrorOf("<script>")).toBeNull();
  });
});
