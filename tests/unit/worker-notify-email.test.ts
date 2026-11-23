import { describe, expect, it } from "vitest";
import { buildRunEmail, type EmailJob } from "@/worker/core/notify-email";
import { createQueueWorker } from "@/worker/core/queue-worker";
import { readMailEnv } from "@/worker/env";
import { createFakeStore, modelError } from "./worker-fake-store";

const SITE = "https://ai.growpin.co/";
const job = (over: Partial<EmailJob> = {}): EmailJob => ({
  id: "n1",
  toEmail: "owner@example.com",
  locale: "en",
  kind: "run_completed",
  runId: "run-1",
  agencyId: "agency-1",
  clientName: "Sahel Dental",
  typeNameEn: "90-day lead generation plan",
  typeNameAr: "خطة توليد العملاء المحتملين",
  runStatus: "completed",
  ...over,
});
const OPTS = { runConcurrency: 2, digestConcurrency: 1, leaseSeconds: 120, renewEveryMs: 60_000, retryDelaySeconds: 30 };
const deps = (f: ReturnType<typeof createFakeStore>) => ({ store: f.store, callModel: (async () => modelError("upstream")) as never });

describe("buildRunEmail", () => {
  it("builds an English email with the client, the deliverable and a link to the run", () => {
    const m = buildRunEmail(job(), SITE);
    expect(m.subject).toBe("90-day lead generation plan for Sahel Dental is ready");
    expect(m.text).toContain("https://ai.growpin.co/en/app/agency-1/runs/run-1");
    expect(m.html).toContain('href="https://ai.growpin.co/en/app/agency-1/runs/run-1"');
    expect(m.html).not.toContain('dir="rtl"');
  });

  it("builds an Arabic email, right to left, in Arabic", () => {
    const m = buildRunEmail(job({ locale: "ar" }), SITE);
    expect(m.subject).toContain("جاهز");
    expect(m.subject).toContain("خطة توليد العملاء المحتملين");
    expect(m.html).toContain('dir="rtl"');
    expect(m.text).toContain("https://ai.growpin.co/ar/app/agency-1/runs/run-1");
  });

  it.each([
    ["run_waiting", "Your input is needed"],
    ["run_needs_revision", "needs revision"],
    ["run_blocked", "is blocked"],
    ["run_failed", "failed"],
    ["run_cancelled", "was cancelled"],
  ])("has a subject for %s", (kind, phrase) => {
    expect(buildRunEmail(job({ kind }), SITE).subject).toContain(phrase);
  });

  it("escapes client names in the html and never puts raw markup in it", () => {
    const m = buildRunEmail(job({ clientName: '<script>alert("x")</script> & Co' }), SITE);
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("&amp; Co");
  });
});

describe("readMailEnv", () => {
  it("needs all three settings", () => {
    const all = { RESEND_API_KEY: "re_x", EMAIL_FROM: "GrowPin <no-reply@growpin.co>", SITE_URL: "https://ai.growpin.co" };
    expect(readMailEnv(all)).toEqual({ apiKey: "re_x", from: "GrowPin <no-reply@growpin.co>", siteUrl: "https://ai.growpin.co" });
    expect(readMailEnv({ ...all, RESEND_API_KEY: "" })).toBeNull();
    expect(readMailEnv({ ...all, EMAIL_FROM: undefined })).toBeNull();
    expect(readMailEnv({ ...all, SITE_URL: "  " })).toBeNull();
  });
});

describe("queue worker emails", () => {
  it("sends a claimed email and marks it sent", async () => {
    const f = createFakeStore({ runs: [], emails: [job()] });
    const sent: { to: string; subject: string }[] = [];
    const w = createQueueWorker(deps(f), { ...OPTS, mailer: { siteUrl: SITE, send: async (m) => (sent.push(m), true) } });
    await w.tick();
    await w.idle();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("owner@example.com");
    expect(f.emailState.get("n1")).toMatchObject({ sent: true, attempts: 1 });
  });

  it("does not mark it sent when the send fails, and the next claim retries it", async () => {
    const f = createFakeStore({ runs: [], emails: [job()] });
    let ok = false;
    const w = createQueueWorker(deps(f), { ...OPTS, mailer: { siteUrl: SITE, send: async () => ok } });
    await w.tick();
    await w.idle();
    expect(f.emailState.get("n1")).toMatchObject({ sent: false, attempts: 1 });
    f.advance(61_000);
    ok = true;
    await w.tick();
    await w.idle();
    expect(f.emailState.get("n1")).toMatchObject({ sent: true, attempts: 2 });
  });

  it("treats a throwing mailer as a failed send", async () => {
    const f = createFakeStore({ runs: [], emails: [job()] });
    const w = createQueueWorker(deps(f), { ...OPTS, mailer: { siteUrl: SITE, send: async () => { throw new Error("network"); } } });
    await w.tick();
    await w.idle();
    expect(f.emailState.get("n1")).toMatchObject({ sent: false, attempts: 1 });
  });

  it("sends nothing and claims nothing when no mailer is configured", async () => {
    const f = createFakeStore({ runs: [], emails: [job()] });
    const w = createQueueWorker(deps(f), OPTS);
    await w.tick();
    await w.idle();
    expect(f.emailState.get("n1")).toMatchObject({ sent: false, attempts: 0 });
  });

  it("gives up after three attempts", async () => {
    const f = createFakeStore({ runs: [], emails: [job()] });
    let calls = 0;
    const w = createQueueWorker(deps(f), { ...OPTS, mailer: { siteUrl: SITE, send: async () => (calls++, false) } });
    for (let i = 0; i < 5; i++) {
      await w.tick();
      await w.idle();
      f.advance(61_000);
    }
    expect(calls).toBe(3);
  });
});
