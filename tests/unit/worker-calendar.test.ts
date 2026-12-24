import { describe, expect, it, vi } from "vitest";
import type { ModelRequest, ModelResult } from "@/lib/ai/openrouter";
import type { CalendarOptions as ChannelOptions, LegacyCalendarOptions as CalendarOptions } from "@/lib/reports/calendar-options";
import { cannedOutput } from "@/lib/ai/schemas";
import { fakeCalendarAnswer } from "@/lib/ai/transport";
import { CHANNELS } from "@/lib/reports/channels";
import { advanceRun } from "@/worker/core/run";
import { executeStep } from "@/worker/core/step";
import type { Deps, RunRow, StepSpec } from "@/worker/core/types";
import type { AccountReader } from "@/worker/meta/reader";
import { MetaError } from "@/lib/meta/oauth";
import { createFakeStore, makeRun, modelError, okJson, scriptedModel, type FakeAccount, type ModelReply } from "./worker-fake-store";

const agentOf = (req: ModelRequest) => /^PROMPT-([a-z0-9_]+)/.exec(req.system)?.[1] ?? "?";
const step = (agent: string) => ({ agent, task: `Do ${agent}`, depends_on: [], rationale: "r" });
const PLAN = { ...(cannedOutput("planner") as object), steps: [step("content_social"), step("creative")] };
const plan = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ date: `2027-01-${String(2 + i * 2).padStart(2, "0")}`, channel: "Instagram & Facebook + LinkedIn", format: "Reel", topic: `Topic ${i + 1}` }));
const specialist = (agent: string, calendar: unknown[]) => {
  const base = cannedOutput("specialist") as { data: object };
  return { narrative: `NARR-${agent}`, data: { ...base.data, calendar } };
};
const FAKE = (cannedOutput("calendar") as { posts: object[] }).posts[0] as Record<string, unknown>;

// The writer answers the posts it was asked for.
const asked = (req: ModelRequest) =>
  JSON.parse(/POSTS TO WRITE \(JSON\)\n(\[[^\n]*\])/.exec(req.user)![1]) as { ref: number; category: string }[];
const write = (req: ModelRequest, drop: number[] = []) =>
  okJson({
    posts: asked(req)
      .filter((s) => !drop.includes(s.ref))
      .map((s) => ({ ...FAKE, ref: s.ref, category: s.category, idea: `Idea ${s.ref}`, caption_social_en: `CAPTION-${s.ref}`, pinned_comment_ar: "اكتب عايز" })),
  });

function harness(o: {
  run?: Partial<RunRow>;
  entries?: number;
  writer?: (req: ModelRequest, n: number) => ModelResult;
  verdicts?: ("pass" | "needs_revision")[];
  specialists?: string[];
  accounts?: FakeAccount[];
  reader?: AccountReader;
  analyst?: ModelReply[];
} = {}) {
  const f = createFakeStore({ runs: [makeRun({ type_key: "content_calendar", ...o.run })], accounts: o.accounts });
  const analyst = [...(o.analyst ?? [])];
  let writes = 0;
  const verdicts = [...(o.verdicts ?? ["pass"])];
  const model = scriptedModel((req) => {
    const a = agentOf(req);
    if (a === "director_plan") return okJson(PLAN);
    if (a === "account_analyst") {
      const r = analyst.shift();
      if (!r) throw new Error("no analyst reply left");
      return typeof r === "function" ? r(req) : r;
    }
    if (a === "qa_reviewer") return okJson({ ...(cannedOutput("qa") as object), verdict: verdicts.shift() ?? "pass" });
    if (a === "director_consolidate") return okJson({ ...specialist(a, []), narrative: "CONSOLIDATED" });
    if (a === "calendar_writer" || a === "article_writer") return (o.writer ?? ((r) => write(r)))(req, ++writes);
    return okJson(specialist(a, a === "content_social" ? plan(o.entries ?? 10) : []));
  });
  const deps: Deps = {
    store: f.store,
    callModel: model.fn,
    runner: { runSpecialists: (specs: StepSpec[]) => Promise.all(specs.map((s) => executeStep(deps, s))) },
    waitForAnswers: async () => "pending",
    accountReader: o.reader ? () => o.reader! : undefined,
  };
  const requests = (agent: string) => model.requests.filter((r) => agentOf(r) === agent);
  const run = () => f.runs.get("run-1")!;
  const calendar = () => (run().result as { data: { data: { calendar: Record<string, string>[] } } }).data.data.calendar;
  const steps = async () => (await f.store.listSteps("run-1")).map((s) => s.step_key);
  return { f, deps, model, requests, run, calendar, steps, order: () => model.requests.map(agentOf) };
}

describe("a content calendar run", () => {
  it("writes every planned post in batches, between the specialists and the consolidation", async () => {
    const h = harness();
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    expect((await h.steps()).filter((k) => k.startsWith("cal:")).sort()).toEqual(["cal:1", "cal:2", "cal:3"]);
    const order = h.order();
    expect(order.indexOf("calendar_writer")).toBeGreaterThan(order.lastIndexOf("creative"));
    expect(order.lastIndexOf("calendar_writer")).toBeLessThan(order.indexOf("director_consolidate"));
    expect(h.calendar()).toHaveLength(10);
    expect(h.calendar().map((c) => c.date)).toEqual(plan(10).map((p) => p.date));
    expect(h.calendar()[9]).toMatchObject({ topic: "Idea 10", caption_social_en: "CAPTION-10" });
    // Engagement posts never keep a pinned comment, whatever the writer sent.
    expect(h.calendar()[0].pinned_comment_ar).toBe("");
    expect(h.calendar()[1].pinned_comment_ar).toBe("اكتب عايز");
    // The reviewer reads the posts that will be published.
    expect(h.requests("qa_reviewer")[0].user).toContain("CAPTION-7");
  });

  it("gives the planner of dates today's date, and the writer the whole plan and the strategy", async () => {
    const h = harness({ run: { created_at: "2026-12-02T09:00:00Z" } });
    await advanceRun(h.deps, "run-1");
    expect(h.requests("content_social")[0].user).toContain("TODAY\n2026-12-02");
    const first = h.requests("calendar_writer")[0].user;
    expect(first).toContain("Topic 10");
    expect(first).toContain("NARR-content_social");
    expect(first).toContain("CLIENT PROFILE");
    expect(asked(h.requests("calendar_writer")[0]).map((s) => s.ref)).toEqual([1, 2, 3, 4]);
  });

  it("asks again, saying what was wrong, when a batch comes back short", async () => {
    const h = harness({ entries: 4, writer: (req, n) => (n === 1 ? write(req, [3]) : write(req)) });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.requests("calendar_writer")[1].user).toContain("post 3 is missing");
    expect(h.calendar().every((c) => c.caption_social_en)).toBe(true);
  });

  it("does not write the posts again for a QA revision, nor send them back to the consolidation", async () => {
    const h = harness({ verdicts: ["needs_revision", "pass"] });
    await advanceRun(h.deps, "run-1");
    expect(h.requests("calendar_writer")).toHaveLength(3);
    expect(h.requests("director_consolidate")[1].user).not.toContain("CAPTION-1");
    expect(h.calendar()[0].caption_social_en).toBe("CAPTION-1");
  });

  it("fails the run when the posts cannot be written", async () => {
    const h = harness({ writer: () => modelError("credits") });
    await advanceRun(h.deps, "run-1");
    expect(h.run()).toMatchObject({ status: "failed", error_code: "credits" });
    expect(h.order()).not.toContain("director_consolidate");
  });

  it("writes nothing when there are no dates, or for another kind of deliverable", async () => {
    const none = harness({ entries: 0 });
    await advanceRun(none.deps, "run-1");
    expect(none.run().status).toBe("completed");
    expect(none.order()).not.toContain("calendar_writer");
    const other = harness({ run: { type_key: "custom" } });
    await advanceRun(other.deps, "run-1");
    expect(other.order()).not.toContain("calendar_writer");
  });
});

const ANSWERS: CalendarOptions = { platforms: ["linkedin"], length: "2w", per_week: 2, language: "en", designer_notes: false, image_prompts: false, summary: false, review: true };
const answered = (patch: Partial<CalendarOptions> = {}, run: Partial<RunRow> = {}) =>
  harness({
    run: { options: { ...ANSWERS, ...patch }, created_at: "2026-12-01T09:00:00Z", ...run },
    entries: 1,
    writer: (req) =>
      okJson({ posts: asked(req).map((s) => ({ ...FAKE, ref: s.ref, category: s.category, idea: `Idea ${s.ref}`, caption_linkedin_en: `LINKEDIN-${s.ref}`, pinned_comment_en: "Comment YES" })) }),
  });

describe("a content calendar started with answers", () => {
  it("plans without the Director, and runs only the content specialist, the writer and the check", async () => {
    const h = answered();
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.order()).toEqual(["content_social", "calendar_writer", "qa_reviewer"]);
    expect(h.run()).toMatchObject({ status: "completed", qa_verdict: "pass" });
    expect(h.run().plan).toMatchObject({ steps: [{ agent: "content_social" }] });
    // The plan and the assembled report are recorded as steps that cost nothing.
    const steps = await h.f.store.listSteps("run-1");
    for (const key of ["plan", "consolidate"]) expect(steps.find((s) => s.step_key === key)).toMatchObject({ status: "completed", cost_usd: 0, model: null });
  });

  it("writes exactly the posts, dates, channel and fields that were chosen", async () => {
    const h = answered();
    await advanceRun(h.deps, "run-1");
    expect(h.calendar().map((c) => c.date)).toEqual(["2026-12-05", "2026-12-08", "2026-12-12", "2026-12-15"]);
    expect(h.calendar()[0]).toMatchObject({ channel: "LinkedIn", caption_linkedin_en: "LINKEDIN-1" });
    for (const unwanted of ["caption_social_en", "caption_linkedin_ar", "image_prompt", "visual_direction"]) expect(h.calendar()[0][unwanted]).toBeUndefined();
    const planner = h.requests("content_social")[0].user;
    for (const s of ["2026-12-05", "2026-12-15", "LinkedIn", "exactly 4"]) expect(planner).toContain(s);
    const writer = h.requests("calendar_writer")[0];
    const fields = (writer.jsonSchema!.schema as { properties: { posts: { items: { properties: object } } } }).properties.posts.items.properties;
    expect(Object.keys(fields)).not.toContain("image_prompt");
    expect(writer.system).not.toContain('"caption_social_en"');
  });

  it("finishes as not checked when the check is switched off", async () => {
    const h = answered({ review: false });
    await advanceRun(h.deps, "run-1");
    expect(h.order()).toEqual(["content_social", "calendar_writer"]);
    expect(h.run()).toMatchObject({ status: "completed", qa_verdict: "not_checked" });
    expect(h.run().plan).toMatchObject({ review: false });
    expect(h.calendar()).toHaveLength(4);
  });

  it("runs the Director's summary and the extra agents only when asked", async () => {
    const h = answered({ summary: true }, { requested_agents: ["creative", "content_social"] });
    await advanceRun(h.deps, "run-1");
    expect(h.order().filter((a) => a !== "calendar_writer").sort()).toEqual(["content_social", "creative", "director_consolidate", "qa_reviewer"]);
    expect((h.run().result as { narrative: string }).narrative).toBe("CONSOLIDATED");
    const plain = answered();
    await advanceRun(plain.deps, "run-1");
    expect((plain.run().result as { narrative: string }).narrative).toBe("NARR-content_social");
  });

  it("pays for no rewrite when there is no summary to rewrite", async () => {
    const h = harness({ run: { options: ANSWERS, created_at: "2026-12-01T09:00:00Z" }, verdicts: ["needs_revision"], writer: (req) => write(req), entries: 1 });
    // The writer here answers the full shape; only the verdict matters.
    await advanceRun(h.deps, "run-1");
    await advanceRun(h.deps, "run-1");
    await advanceRun(h.deps, "run-1");
    expect(h.run()).toMatchObject({ status: "needs_revision", qa_verdict: "needs_revision" });
    expect(h.order()).not.toContain("director_consolidate");
    expect(h.requests("qa_reviewer")).toHaveLength(1);
  });
});


const CHANNEL: ChannelOptions = { channel: "instagram", audience: "", length: "2w", per_week: 2, article_length: null, language: "en", designer_notes: false, image_prompts: false, summary: false, review: true };
const forChannel = (patch: Partial<ChannelOptions> = {}) =>
  harness({
    run: { options: { ...CHANNEL, ...patch }, created_at: "2026-12-01T09:00:00Z" },
    entries: 1,
    writer: (req) => okJson(fakeCalendarAnswer(req.user, cannedOutput("calendar"))),
  });

describe("a calendar made for one channel", () => {
  it("gives the planner, the writer and the check the channel guide and the audience note", async () => {
    const h = forChannel({ audience: "Clinic owners in Cairo" });
    await advanceRun(h.deps, "run-1");
    expect(h.run().status).toBe("completed");
    for (const agent of ["content_social", "calendar_writer", "qa_reviewer"]) {
      expect(h.requests(agent)[0].user, agent).toContain("CHANNEL GUIDE\nInstagram");
      expect(h.requests(agent)[0].user, agent).toContain("Clinic owners in Cairo");
    }
    expect(h.requests("content_social")[0].user).toContain("choose each format from: Reel");
    expect(h.calendar()).toHaveLength(4);
    expect(h.calendar()[0]).toMatchObject({ channel: "Instagram", channel_key: "instagram" });
    expect(h.calendar()[0].caption_en).toBeTruthy();
  });

  it("asks a TikTok writer for scripts and an X writer for no on-screen text", async () => {
    const tiktok = forChannel({ channel: "tiktok" });
    await advanceRun(tiktok.deps, "run-1");
    expect(tiktok.requests("calendar_writer")[0].system).toContain('"script_en"');
    const x = forChannel({ channel: "x" });
    await advanceRun(x.deps, "run-1");
    expect(x.requests("calendar_writer")[0].system).not.toContain('"on_screen_en"');
    expect(x.run().status).toBe("completed");
  });

  it("writes a blog one article per step with the article writer", async () => {
    const h = forChannel({ channel: "blog", per_week: 1, article_length: "short", language: "both" });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    const steps = await h.f.store.listSteps("run-1");
    expect(steps.filter((s) => s.step_key.startsWith("cal:")).map((s) => [s.step_key, s.agent_key]).sort()).toEqual([
      ["cal:1", "article_writer"],
      ["cal:2", "article_writer"],
      ["cal:3", "article_writer"],
      ["cal:4", "article_writer"],
    ]);
    expect(h.requests("article_writer")[0].user).toContain("About 800 words, in Arabic");
    expect(h.calendar()).toHaveLength(2);
    for (const c of h.calendar()) {
      expect(c.channel_key).toBe("blog");
      expect(c.title_ar).toBeTruthy();
      expect(c.title_en).toBeTruthy();
    }
  });

  it("finishes a run started with the old answers the old way", async () => {
    const h = answered();
    await advanceRun(h.deps, "run-1");
    expect(h.run().status).toBe("completed");
    expect(h.requests("calendar_writer")[0].system).toContain('"caption_linkedin_en"');
    expect(h.requests("calendar_writer")[0].user).not.toContain("CHANNEL GUIDE");
    expect(h.calendar()[0].channel_key).toBeUndefined();
  });
});

// The canned writer must satisfy every channel's own checks, in both languages, or e2e would only
// pass after retries.
describe("the canned writer", () => {
  it.each(CHANNELS)("writes a %s calendar that passes the checks first time", async (channel) => {
    const blog = channel === "blog";
    const h = forChannel({ channel, language: "both", per_week: blog ? 1 : 2, article_length: blog ? "long" : null, designer_notes: !blog, image_prompts: true });
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
  });
});

// Before an Instagram or Facebook calendar is planned, the client's own account is read.
const IG: FakeAccount = { id: "acc-ig", clientId: "client-1", platform: "instagram", externalId: "17841400000000001", handle: "niledental", status: "connected", token: "IGQ-token" };
const FB: FakeAccount = { id: "acc-fb", clientId: "client-1", platform: "facebook", externalId: "100000000000001", handle: "Nile Dental", status: "connected", token: "EAA-token" };
const READER: AccountReader = {
  profile: async () => ({ handle: "niledental", followers: 4200 }),
  recentPosts: async () => ({
    posts: [{ id: "17895432101234561", date: "2026-12-10T10:00:00.000Z", format: "reel", caption: "Tips", likes: 312, comments: 41, views: null }],
    next: null,
  }),
  postInsights: async () => ({}),
  accountInsights: async () => ({}),
};
const toolTurn = (calls: [string, unknown][], costUsd = 0.01): ModelResult => ({
  ok: true,
  text: "",
  toolCalls: calls.map(([name, args], i) => ({ id: `c-${i}`, name, arguments: JSON.stringify(args) })),
  usage: { tokensIn: 100, tokensOut: 50, costUsd },
  latencyMs: 5,
});
const ANALYST: ModelReply[] = [
  toolTurn([["get_profile", {}], ["list_recent_posts", { limit: 10 }]]),
  toolTurn([["submit_findings", { summary: "Reels lead.", findings: [{ text: "ACCOUNT-FINDING-ONE reels get 312 likes.", post_ids: ["17895432101234561"] }], missing: [] }]]),
];
const checked = (patch: Partial<ChannelOptions> = {}, o: { accounts?: FakeAccount[]; analyst?: ModelReply[]; reader?: AccountReader } = {}) =>
  harness({
    run: { options: { ...CHANNEL, ...patch }, created_at: "2026-12-15T09:00:00Z" },
    entries: 1,
    writer: (req) => okJson(fakeCalendarAnswer(req.user, cannedOutput("calendar"))),
    accounts: o.accounts ?? [IG, FB],
    analyst: o.analyst ?? ANALYST,
    reader: o.reader ?? READER,
  });

describe("an Instagram or Facebook calendar", () => {
  it("checks the account first, and the content plan is built on what it found", async () => {
    const h = checked();
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    const order = h.order();
    expect(order.indexOf("account_analyst")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("account_analyst")).toBeLessThan(order.indexOf("content_social"));
    const user = h.requests("content_social")[0].user;
    expect(user).toContain("ACCOUNT CHECK");
    expect(user).toContain("ACCOUNT-FINDING-ONE");
    // After the channel guide, as the brief says.
    expect(user.indexOf("CHANNEL GUIDE")).toBeLessThan(user.indexOf("ACCOUNT CHECK"));
    expect(await h.steps()).toContain("check:account");
    // The writer is not given it.
    expect(h.requests("calendar_writer")[0].user).not.toContain("ACCOUNT CHECK");
  });

  it("checks a Facebook calendar against the Page", async () => {
    const h = checked({ channel: "facebook" });
    await advanceRun(h.deps, "run-1");
    expect(h.run().status).toBe("completed");
    expect(h.f.tokenReads).toEqual(["client-1:facebook"]);
    expect(h.requests("content_social")[0].user).toContain("ACCOUNT-FINDING-ONE");
  });

  it("does not check the account again when the run is advanced again", async () => {
    const h = checked();
    await advanceRun(h.deps, "run-1");
    const analyst = h.requests("account_analyst").length;
    await advanceRun(h.deps, "run-1");
    expect(h.requests("account_analyst")).toHaveLength(analyst);
  });

  it("records no check for a LinkedIn calendar", async () => {
    const h = checked({ channel: "linkedin" });
    await advanceRun(h.deps, "run-1");
    expect(h.run().status).toBe("completed");
    expect(await h.steps()).not.toContain("check:account");
    expect(h.requests("account_analyst")).toHaveLength(0);
    expect(h.f.tokenReads).toEqual([]);
  });

  it("records no check for a calendar answered before channels were chosen", async () => {
    const h = answered();
    await advanceRun(h.deps, "run-1");
    expect(h.run().status).toBe("completed");
    expect(await h.steps()).not.toContain("check:account");
  });

  it("completes without the check when the account has expired, and says so", async () => {
    const h = checked(
      {},
      {
        reader: {
          ...READER,
          recentPosts: async () => {
            throw new MetaError("token", "Meta rejected the access token");
          },
        },
        analyst: [toolTurn([["get_profile", {}], ["list_recent_posts", { limit: 10 }]])],
      },
    );
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    expect(h.f.expired).toEqual(["acc-ig"]);
    const step = (await h.f.store.listSteps("run-1")).find((s) => s.step_key === "check:account")!;
    expect(step).toMatchObject({ status: "completed", data: { status: "skipped", reason: "expired" } });
    expect(h.requests("content_social")[0].user).not.toContain("ACCOUNT CHECK");
  });

  it("completes when the client has no account connected", async () => {
    const h = checked({}, { accounts: [] });
    await advanceRun(h.deps, "run-1");
    expect(h.run().status).toBe("completed");
    expect(h.requests("account_analyst")).toHaveLength(0);
    expect(h.requests("content_social")[0].user).not.toContain("ACCOUNT CHECK");
  });

  it("asks again later while another worker holds the check", async () => {
    const h = checked();
    await h.f.store.claimStep("run-1", "check:account", "account_analyst", [], null);
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "retry_later" });
    expect(h.requests("content_social")).toHaveLength(0);
    expect(h.requests("account_analyst")).toHaveLength(0);
  });
});

describe("a calendar that is finished", () => {
  it("goes to the Content board when it passed, and is sent again if the worker stopped before that", async () => {
    const h = answered();
    await advanceRun(h.deps, "run-1");
    expect(h.f.sent).toEqual(["run-1"]);
    // The database adds a calendar's posts once, however often it is sent.
    await advanceRun(h.deps, "run-1");
    expect(h.f.sent).toEqual(["run-1", "run-1"]);
  });

  it("waits for a person when nobody checked it", async () => {
    const h = answered({ review: false });
    await advanceRun(h.deps, "run-1");
    await advanceRun(h.deps, "run-1");
    expect(h.f.sent).toEqual([]);
  });

  it("stays finished when the board cannot be reached", async () => {
    const h = answered();
    h.f.store.sendCalendar = async () => {
      throw new Error("down");
    };
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await advanceRun(h.deps, "run-1")).toEqual({ state: "done" });
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
    expect(h.run().status).toBe("completed");
  });
});
