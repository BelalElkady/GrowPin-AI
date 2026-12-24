import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";
import { badgeText, bellKey, linkCounts, linkMonth, notificationHref } from "@/lib/notifications/format";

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

describe("notificationHref", () => {
  const n = { agencyId: "a1", runId: null, clientId: "c1", clientName: "Nakhla", month: null };
  it("opens the run of a run event", () => {
    expect(notificationHref({ ...n, runId: "r1" })).toBe("/app/a1/runs/r1");
  });
  it("opens the month the news is about", () => {
    expect(notificationHref({ ...n, month: "2027-02" })).toBe("/app/a1/content?client=c1&month=2027-02");
    expect(notificationHref({ ...n, clientName: "", month: "2027-02" })).toBe("/app/a1/content");
    expect(notificationHref({ ...n, runId: "r1", month: "2027-02" })).toBe("/app/a1/runs/r1");
  });
  it("opens the client's content for the others, or all content without the client", () => {
    expect(notificationHref(n)).toBe("/app/a1/content?client=c1");
    expect(notificationHref({ ...n, clientName: "" })).toBe("/app/a1/content");
    expect(notificationHref({ ...n, clientId: null })).toBe("/app/a1/content");
  });
});

describe("linkCounts", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const live = { withdrawn_at: null, expired_at: null, expires_at: "2026-12-23T10:00:00Z" };
  const item = (decision: string | null, decided_via: string | null, closed_at: string | null = null) => ({ decision, decided_via, closed_at });
  const items = [item("approved", "link"), item("approved", "link"), item("changes", "link"), item("approved", "recorded"), item(null, null)];
  it("counts the client's own answers, not what the team recorded", () => {
    expect(linkCounts({ ...live, approval_items: items }, now)).toEqual({ approved: 2, changes: 1, unanswered: 1 });
  });
  it("waits for no answer once the link ended", () => {
    for (const ended of [{ withdrawn_at: "2026-12-22T09:00:00Z" }, { expired_at: "2026-12-22T09:00:00Z" }, { expires_at: "2026-12-22T10:00:00Z" }])
      expect(linkCounts({ ...live, ...ended, approval_items: items }, now)).toEqual({ approved: 2, changes: 1, unanswered: 0 });
    expect(linkCounts({ ...live, approval_items: [item(null, null, "2026-12-22T09:00:00Z")] }, now).unanswered).toBe(0);
  });
  it("is nothing for a link the reader cannot see", () => {
    expect(linkCounts(null, now)).toEqual({ approved: 0, changes: 0, unanswered: 0 });
  });
});

describe("linkMonth", () => {
  const now = new Date("2026-12-22T10:00:00Z");
  const post = (scheduled_on: string | null, decision: string | null, decided_via: string | null) => ({ decision, decided_via, closed_at: null, posts: { scheduled_on } });
  const link = {
    withdrawn_at: null,
    expired_at: null,
    expires_at: "2026-12-23T10:00:00Z",
    approval_items: [
      post("2027-08-01", "approved", "link"),
      post("2027-06-02", "changes", "link"),
      post("2027-04-01", "approved", "recorded"),
      post(null, "approved", "link"),
      post("2027-03-05", null, null),
      post("2027-02-28", null, null),
    ],
  };
  it("is the month of the earliest post the news is about", () => {
    expect(linkMonth(link, "approval_answered", now)).toBe("2027-06");
    expect(linkMonth(link, "approval_expiring", now)).toBe("2027-02");
  });
  it("is none without a date, without such posts, or without the link", () => {
    expect(linkMonth({ ...link, approval_items: [post(null, "approved", "link")] }, "approval_answered", now)).toBeNull();
    expect(linkMonth({ ...link, withdrawn_at: "2026-12-22T09:00:00Z" }, "approval_expiring", now)).toBeNull();
    expect(linkMonth(null, "approval_answered", now)).toBeNull();
  });
});

describe("the bell's text", () => {
  type Said = Parameters<typeof bellKey>[0];
  const say = (locale: "en" | "ar", n: Said, v: Record<string, string | number> = {}) =>
    createTranslator({ locale, messages: locale === "ar" ? ar : en, namespace: "notifications" })(`kind.${bellKey(n)}` as never, {
      type: "Plan", client: n.clientName, contact: "Mona", approved: 0, changes: 0, unanswered: 0, waiting: 0, ...v,
    } as never);
  const work = (kind: string, clientName = "Nakhla") => ({ kind, runId: null, clientName, unanswered: 0, previewStatus: null, reviews: true });
  it("shows both counts of an answer", () => {
    expect(say("en", work("approval_answered"), { approved: 10, changes: 2 })).toBe("Mona (Nakhla) answered: 10 approved, 2 need changes.");
  });
  it("stays true when nothing waits any more", () => {
    expect(say("en", work("post_review_needed"))).toBe("No post of Nakhla waits for review any more.");
    expect(say("en", work("approval_expiring"))).toBe("The link sent to Mona (Nakhla) no longer waits for an answer.");
    expect(say("ar", work("post_review_needed"))).toBe("لم يعد أي منشور لـ Nakhla ينتظر المراجعة.");
    expect(say("ar", work("approval_expiring"))).toBe("لم يعد الرابط المرسل إلى Mona (Nakhla) ينتظر ردًا.");
  });
  it("names nobody to someone who lost the client, and leaves run events as they were", () => {
    for (const kind of ["post_review_needed", "approval_answered", "approval_expiring"]) {
      expect(say("en", work(kind, ""))).toBe("You no longer have access to this project.");
      expect(say("ar", work(kind, ""))).toBe("لم يعد لديك وصول إلى هذا المشروع.");
    }
    expect(bellKey({ ...work("run_failed", ""), runId: "r1", reviews: false })).toBe("run_failed");
  });
  it("does not ask for a review from someone who no longer reviews", () => {
    expect(say("en", { ...work("post_review_needed"), reviews: false }, { waiting: 3 })).toBe("You no longer review the posts of Nakhla.");
    expect(say("ar", { ...work("post_review_needed"), reviews: false }, { waiting: 3 })).toBe("لم تعد مراجعة منشورات Nakhla من مهامك.");
    expect(bellKey({ ...work("approval_answered"), reviews: false })).toBe("approval_answered");
  });
  it("speaks of a connected system, and leads to it on the project page", () => {
    expect(say("en", work("system_attention"))).toBe("A CRM or ERP connection of Nakhla needs your attention.");
    expect(say("ar", work("system_key_expiring"))).toContain("Nakhla");
    expect(say("en", work("system_attention", ""))).toBe("You no longer have access to this project.");
    const n = { runId: null, agencyId: "a1", clientId: "c1", month: "2026-12" };
    expect(notificationHref({ ...n, kind: "system_attention", clientName: "Nakhla" })).toBe("/app/a1/projects/c1?tab=profile#client-systems");
    expect(notificationHref({ ...n, kind: "system_attention", clientName: "" })).toBe("/app/a1/projects");
  });
  it("says why a link cannot be answered, while posts are unanswered", () => {
    const n = { ...work("approval_expiring"), unanswered: 2 };
    expect(say("en", { ...n, previewStatus: "failed" })).toBe("The link sent to Mona (Nakhla) expires within 2 days and cannot be answered: its designs could not be prepared.");
    for (const previewStatus of ["queued", "running"]) expect(say("en", { ...n, previewStatus })).toContain("its designs are still being prepared.");
    expect(say("ar", { ...n, previewStatus: "failed" })).toContain("تعذّر تجهيز تصاميمه");
    expect(bellKey({ ...n, previewStatus: "ready" })).toBe("approval_expiring");
    expect(bellKey({ ...n, unanswered: 0, previewStatus: "failed" })).toBe("approval_expiring");
  });
});
