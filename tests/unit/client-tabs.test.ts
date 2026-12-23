import { describe, expect, it } from "vitest";
import { CLIENT_TABS, clientTabHref, parseClientTab } from "@/lib/clients/tabs";

describe("parseClientTab", () => {
  it("keeps every known tab", () => {
    for (const tab of CLIENT_TABS) expect(parseClientTab(tab)).toBe(tab);
  });

  it.each([undefined, "", "nope", "Profile", ["profile"], ["profile", "overview"]])("reads %j as overview", (raw) => {
    expect(parseClientTab(raw)).toBe("overview");
  });
});

describe("client contacts tab", () => {
  it("is a known tab", () => {
    expect(parseClientTab("contacts")).toBe("contacts");
  });
});

describe("clientTabHref", () => {
  it("has no query for the overview", () => {
    expect(clientTabHref("a1", "c1", "overview")).toBe("/app/a1/projects/c1");
    expect(clientTabHref("a1", "c1", "overview", "client-setup")).toBe("/app/a1/projects/c1#client-setup");
  });

  it("puts the tab in the query, before the hash", () => {
    expect(clientTabHref("a1", "c1", "profile")).toBe("/app/a1/projects/c1?tab=profile");
    expect(clientTabHref("a1", "c1", "profile", "client-accounts")).toBe("/app/a1/projects/c1?tab=profile#client-accounts");
  });
});
