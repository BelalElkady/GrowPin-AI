import { describe, expect, it } from "vitest";
import { buildEmail, type EmailJob } from "@/worker/core/notify-email";
import { createQueueWorker } from "@/worker/core/queue-worker";
import { readMailEnv } from "@/worker/env";
import runEmails from "./fixtures/run-emails.json";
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
  clientId: "client-1",
  contactName: "",
  approved: 0,
  changes: 0,
  unanswered: 0,
  waiting: 0,
  previewStatus: null,
  month: null,
  ...over,
});
// A job about posts: it has no run.
const work = (over: Partial<EmailJob>): EmailJob =>
  job({ kind: "approval_answered", runId: null, typeNameEn: "", typeNameAr: "", runStatus: "", clientName: "Nakhla", contactName: "Mona", ...over });
const OPTS = { runConcurrency: 2, digestConcurrency: 1, leaseSeconds: 120, renewEveryMs: 60_000, retryDelaySeconds: 30 };
const deps = (f: ReturnType<typeof createFakeStore>) => ({ store: f.store, callModel: (async () => modelError("upstream")) as never });

describe("buildEmail for runs", () => {
  it("builds an English email with the client, the deliverable and a link to the run", () => {
    const m = buildEmail(job(), SITE);
    expect(m.subject).toBe("90-day lead generation plan for Sahel Dental is ready");
    expect(m.text).toContain("https://ai.growpin.co/en/app/agency-1/runs/run-1");
    expect(m.html).toContain('href="https://ai.growpin.co/en/app/agency-1/runs/run-1"');
    expect(m.html).not.toContain('dir="rtl"');
  });

  it("builds an Arabic email, right to left, in Arabic", () => {
    const m = buildEmail(job({ locale: "ar" }), SITE);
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
    expect(buildEmail(job({ kind }), SITE).subject).toContain(phrase);
  });

  it("strips control characters from the subject, so a client name cannot add headers", () => {
    const evil = "Evil" + String.fromCharCode(13, 10) + "Bcc: attacker@example.com" + String.fromCharCode(0);
    const m = buildEmail(job({ clientName: evil }), SITE);
    expect([...m.subject].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)).toBe(false);
    expect(m.subject.length).toBeLessThanOrEqual(200);
  });

  it("escapes client names in the html and never puts raw markup in it", () => {
    const m = buildEmail(job({ clientName: '<script>alert("x")</script> & Co' }), SITE);
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).toContain("&amp; Co");
  });
});

describe("run emails and the ones before posts", () => {
  // fixtures/run-emails.json holds what buildRunEmail returned at commit 9553283, before this file
  // knew about posts.
  it("are the same to the character", () => {
    expect(runEmails).toHaveLength(24);
    for (const r of runEmails) {
      const { kind, clientName } = r;
      expect(buildEmail(job({ kind, clientName, locale: r.locale as "en" | "ar" }), SITE)).toEqual(r.email);
    }
  });
});

describe("buildEmail for posts and approvals", () => {
  it.each([
    ["en", "system_attention", "A CRM or ERP connection of Nakhla needs your attention", "Open the project"],
    ["en", "system_key_expiring", "The key of a CRM or ERP connection of Nakhla is about to expire", "Open the project"],
    ["ar", "system_attention", "Nakhla", "افتح المشروع"],
    ["ar", "system_key_expiring", "Nakhla", "افتح المشروع"],
  ] as const)("in %s about a connected system: %s", (locale, kind, subject, link) => {
    const m = buildEmail({ ...work({ kind, contactName: "" }), locale }, SITE);
    expect(m.subject).toContain(subject);
    expect(m.text).toContain(`\nhttps://ai.growpin.co/${locale}/app/agency-1/projects/client-1?tab=profile#client-systems\n`);
    expect(m.html).toContain(`>${link}</a>`);
    for (const part of [m.subject, m.text, m.html]) expect(part).not.toMatch(/notifications\.|[{}]|undefined|null/);
  });

  it.each([
    ["en", work({ kind: "post_review_needed", contactName: "", waiting: 3 }), "3 posts of Nakhla wait for your review", "review posts"],
    ["en", work({ approved: 10, changes: 2 }), "Mona (Nakhla) answered: 10 approved, 2 need changes", "you sent"],
    ["en", work({ kind: "approval_expiring", unanswered: 4 }), "The link sent to Mona (Nakhla) expires within 2 days, with 4 posts unanswered", "you sent"],
    ["ar", work({ kind: "post_review_needed", contactName: "", waiting: 3 }), "3 منشورات لـ Nakhla تنتظر مراجعتك", "مراجعة المنشورات"],
    ["ar", work({ approved: 10, changes: 2 }), "وصل رد من Mona (Nakhla): اعتماد 10 منشورات، وطلب تعديل منشورين", "أرسلت"],
    ["ar", work({ kind: "approval_expiring", unanswered: 4 }), "الرابط المرسل إلى Mona (Nakhla) ينتهي خلال يومين وفيه 4 منشورات بلا رد", "أرسلت"],
  ] as const)("in %s: %#", (locale, j, subject, footer) => {
    const m = buildEmail({ ...j, locale }, SITE);
    expect(m.subject).toBe(subject);
    const url = `https://ai.growpin.co/${locale}/app/agency-1/content?client=client-1`;
    expect(m.text).toContain(`\n${url}\n`);
    expect(m.html).toContain(`href="${url}"`);
    expect(m.html).not.toContain("/runs/");
    expect(m.text).toContain(footer);
    expect(m.html.includes('<div dir="rtl">')).toBe(locale === "ar");
    expect(m.html).toContain(`<html lang="${locale}"${locale === "ar" ? ' dir="rtl"' : ""}>`);
    // Every message was found, and filled in.
    for (const part of [m.subject, m.text, m.html]) expect(part).not.toMatch(/notifications\.|[{}]|undefined|null/);
  });

  it("opens the month of the posts", () => {
    const m = buildEmail(work({ approved: 1, month: "2027-02" }), SITE);
    expect(m.text).toContain("\nhttps://ai.growpin.co/en/app/agency-1/content?client=client-1&month=2027-02\n");
    expect(m.html).toContain('href="https://ai.growpin.co/en/app/agency-1/content?client=client-1&amp;month=2027-02"');
  });

  it("warns of a link that cannot be answered without the advice to send it again", () => {
    const expiring = work({ kind: "approval_expiring", unanswered: 2 });
    const failed = buildEmail({ ...expiring, previewStatus: "failed" }, SITE);
    expect(failed.subject).toBe("The link sent to Mona (Nakhla) expires within 2 days and cannot be answered: its designs could not be prepared");
    expect(failed.text).toContain("Open one of its posts and try again.");
    const running = buildEmail({ ...expiring, previewStatus: "running" }, SITE);
    expect(running.subject).toContain("still being prepared");
    expect(running.text).toContain("Open one of its posts");
    for (const m of [failed, running]) {
      expect(m.text).not.toContain("Send the link again");
      expect(m.text).toContain("you sent the approval link");
    }
    expect(buildEmail({ ...expiring, previewStatus: "ready" }, SITE).text).toContain("Send the link again");
    const ar = buildEmail({ ...expiring, locale: "ar", previewStatus: "failed" }, SITE);
    expect(ar.subject).toContain("تعذّر تجهيز تصاميمه");
    expect(ar.text).toContain("افتح أحد منشوراته وحاول مرة أخرى.");
  });

  it.each([
    [1, "منشور واحد لـ Nakhla ينتظر مراجعتك"],
    [2, "منشوران لـ Nakhla ينتظران مراجعتك"],
    [10, "10 منشورات لـ Nakhla تنتظر مراجعتك"],
    [11, "11 منشورًا لـ Nakhla ينتظر مراجعتك"],
    [100, "100 منشور لـ Nakhla ينتظر مراجعتك"],
  ])("counts %i posts in Arabic", (waiting, subject) => {
    expect(buildEmail(work({ kind: "post_review_needed", locale: "ar", waiting }), SITE).subject).toBe(subject);
  });

  it.each([
    [1, 0, "اعتماد منشور واحد، ولا تعديلات مطلوبة"],
    [2, 1, "اعتماد منشورين، وطلب تعديل منشور واحد"],
    [0, 3, "لا منشورات معتمدة، وطلب تعديل 3 منشورات"],
    [12, 11, "اعتماد 12 منشورًا، وطلب تعديل 11 منشورًا"],
    [60, 0, "اعتماد 60 منشورًا، ولا تعديلات مطلوبة"],
    [102, 100, "اعتماد 102 منشور، وطلب تعديل 100 منشور"],
  ])("counts %i approved and %i to change in Arabic", (approved, changes, end) => {
    expect(buildEmail(work({ locale: "ar", approved, changes }), SITE).subject).toBe(`وصل رد من Mona (Nakhla): ${end}`);
  });

  it.each([
    [1, "منشور واحد بلا رد"],
    [2, "منشوران بلا رد"],
    [15, "15 منشورًا بلا رد"],
    [100, "100 منشور بلا رد"],
  ])("counts %i unanswered in Arabic", (unanswered, end) => {
    expect(buildEmail(work({ kind: "approval_expiring", locale: "ar", unanswered }), SITE).subject).toContain(end);
  });

  it("counts one and none in English", () => {
    expect(buildEmail(work({ approved: 0, changes: 1 }), SITE).subject).toBe("Mona (Nakhla) answered: none approved, 1 needs changes");
    expect(buildEmail(work({ approved: 12 }), SITE).subject).toBe("Mona (Nakhla) answered: 12 approved, none need changes");
    expect(buildEmail(work({ kind: "post_review_needed", waiting: 1 }), SITE).subject).toBe("1 post of Nakhla waits for your review");
    expect(buildEmail(work({ kind: "approval_expiring", unanswered: 1 }), SITE).subject).toContain("with 1 post unanswered");
  });

  it.each(["en", "ar"] as const)("escapes names in the html and keeps the subject on one line, in %s", (locale) => {
    const breaks = String.fromCharCode(13, 10, 0x2028, 0x2029, 0x85, 0);
    const contactName = `<img src=x onerror="a()"> & 'Mona'${breaks}Bcc: attacker@example.com`;
    const clientName = `{waiting} <b>$& ${String.fromCharCode(0x202e)}Nakhla</b>`;
    const m = buildEmail(work({ locale, contactName, clientName, approved: 1 }), SITE);
    expect(m.html).not.toMatch(/<img|<b>/);
    expect(m.html).toContain("&lt;img src=x onerror=&quot;a()&quot;&gt; &amp; &#39;Mona&#39; Bcc: attacker@example.com");
    expect(m.subject).not.toMatch(/[\p{Cc}\u2028\u2029\u202a-\u202e]/u);
    // Names are not read as part of the message.
    expect(m.subject).toContain("({waiting} <b>$& Nakhla</b>)");
    expect(buildEmail(work({ contactName: "😀".repeat(200), clientName: "x".repeat(500), approved: 1 }), SITE).subject.length).toBeLessThan(400);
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

  it("sends each email with an idempotency key, so Resend never delivers one twice", async () => {
    const f = createFakeStore({ runs: [], emails: [job()] });
    const keys: (string | undefined)[] = [];
    const w = createQueueWorker(deps(f), { ...OPTS, mailer: { siteUrl: SITE, send: async (m) => (keys.push(m.idempotencyKey), true) } });
    await w.tick();
    await w.idle();
    expect(keys).toEqual(["run-email/n1"]);
  });

  it("sends an email about posts, and writes neither names nor addresses to the log", async () => {
    const f = createFakeStore({ runs: [], emails: [work({ approved: 12 }), work({ id: "n2", kind: "approval_expiring", unanswered: 1 })] });
    const sent: { to: string; subject: string; idempotencyKey?: string }[] = [];
    const lines: string[] = [];
    const send = async (m: (typeof sent)[number]) => (sent.push(m), m.idempotencyKey!.startsWith("run-email/n1/"));
    const w = createQueueWorker(deps(f), { ...OPTS, log: (l) => lines.push(l), mailer: { siteUrl: SITE, send } });
    await w.tick();
    await w.idle();
    expect(sent.map((m) => m.subject)).toEqual(["Mona (Nakhla) answered: 12 approved, none need changes", expect.stringContaining("expires within 2 days")]);
    expect(f.emailState.get("n1")).toMatchObject({ sent: true });
    expect(f.emailState.get("n2")).toMatchObject({ sent: false, attempts: 1 });
    expect(lines.join("\n")).toContain("email n2 not sent");
    expect(lines.join("\n")).not.toMatch(/Mona|Nakhla|example\.com/);
  });

  it("gives a retry about posts the same key while it says the same, and another when it changed", async () => {
    const j = work({ approved: 1 });
    const f = createFakeStore({ runs: [], emails: [j] });
    const keys: string[] = [];
    const w = createQueueWorker(deps(f), { ...OPTS, mailer: { siteUrl: SITE, send: async (m) => (keys.push(m.idempotencyKey!), false) } });
    for (const approved of [1, 1, 2]) {
      j.approved = approved;
      await w.tick();
      await w.idle();
      f.advance(61_000);
    }
    expect(keys).toHaveLength(3);
    expect(keys[0]).toMatch(/^run-email\/n1\/[0-9a-f]{16}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[2]).toMatch(/^run-email\/n1\/[0-9a-f]{16}$/);
  });

  it("never runs two email batches at once", async () => {
    const f = createFakeStore({ runs: [], emails: [job()] });
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const w = createQueueWorker(deps(f), { ...OPTS, mailer: { siteUrl: SITE, send: async () => (await held, true) } });
    await w.tick();
    await w.tick();
    await w.tick();
    expect(f.emailClaims).toBe(1);
    release();
    await w.idle();
    await w.tick();
    await w.idle();
    expect(f.emailClaims).toBe(2); // free again once the batch ended
  });

  it("gives up on a send that hangs, and stop() does not wait for it", async () => {
    const f = createFakeStore({ runs: [], emails: [job()] });
    const w = createQueueWorker(deps(f), { ...OPTS, emailTimeoutMs: 20, mailer: { siteUrl: SITE, send: () => new Promise<boolean>(() => {}) } });
    await w.tick();
    await w.stop();
    expect(f.emailState.get("n1")).toMatchObject({ sent: false, attempts: 1 });
  });
});
