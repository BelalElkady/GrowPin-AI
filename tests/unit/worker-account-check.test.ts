import { describe, expect, it } from "vitest";
import type { ModelRequest, ModelResult, ToolCall } from "@/lib/ai/openrouter";
import { MetaError } from "@/lib/meta/oauth";
import { parseAccountCheck } from "@/lib/reports/account-check";
import { accountCheck } from "@/worker/core/account-check";
import {
  CHECK_COST_CAP_USD,
  CHECK_READ_TIMEOUT_MS,
  CHECK_TURN_TIMEOUT_MS,
  MAX_MODEL_TURNS,
  MAX_TOOL_CALLS,
  MODEL_TIMEOUT_MS,
  STALE_STEP_MINUTES,
} from "@/worker/core/limits";
import type { Deps } from "@/worker/core/types";
import type { AccountReader, PostSummary } from "@/worker/meta/reader";
import { pastEntries } from "@/worker/store/past-calendar";
import { createFakeStore, makeRun, modelError, scriptedModel, type FakeAccount } from "./worker-fake-store";

const ACCOUNT: FakeAccount = {
  id: "acc-1",
  clientId: "client-1",
  platform: "instagram",
  externalId: "17841400000000001",
  handle: "niledental",
  status: "connected",
  token: "IGQ-secret-token",
};

const post = (id: string, over: Partial<PostSummary> = {}): PostSummary => ({
  id,
  date: "2026-12-13T10:00:00.000Z",
  format: "reel",
  caption: "Meet Dr. Salma.",
  likes: 312,
  comments: 41,
  views: null,
  ...over,
});

function fakeReader(over: Partial<AccountReader> = {}): AccountReader {
  return {
    profile: async () => ({ handle: "niledental", followers: 4200, posts: 180 }),
    recentPosts: async () => ({
      posts: [
        post("17895432101234561"),
        post("17895432101234562", { format: "reel", likes: 264, comments: 35 }),
        post("17895432101234563", { format: "image", likes: 87, comments: 6 }),
      ],
      next: null,
    }),
    postInsights: async () => ({ views: 3480 }),
    accountInsights: async () => ({ reach: 18400 }),
    ...over,
  };
}

const toolTurn = (calls: [string, unknown][], costUsd = 0.01): ModelResult => ({
  ok: true,
  text: "",
  toolCalls: calls.map(([name, args], i): ToolCall => ({ id: `c-${name}-${i}`, name, arguments: JSON.stringify(args) })),
  usage: { tokensIn: 100, tokensOut: 50, costUsd },
  latencyMs: 5,
});
const submit = (findings: { text: string; post_ids: string[] }[], costUsd = 0.01) =>
  toolTurn([["submit_findings", { summary: "Reels lead the account.", findings, missing: ["Story views"] }]], costUsd);

const READ = toolTurn([["get_profile", {}], ["list_recent_posts", { limit: 10 }]]);
const run = (over = {}) => makeRun({ type_key: "content_calendar", created_at: "2026-12-15T09:00:00Z", ...over });

function harness(o: {
  replies?: (ModelResult | ((req: ModelRequest) => ModelResult))[];
  accounts?: FakeAccount[];
  reader?: AccountReader | null | "none";
  ceiling?: number;
  past?: Record<string, { date: string; format: string; topic: string }[]>;
} = {}) {
  const f = createFakeStore({
    runs: [run(o.ceiling === undefined ? {} : { cost_ceiling_usd: o.ceiling })],
    accounts: o.accounts ?? [ACCOUNT],
    past: o.past,
  });
  const model = scriptedModel(o.replies ?? [READ, submit([{ text: "Reels get the most likes.", post_ids: ["17895432101234561"] }])]);
  const opts: { timeoutMs?: number }[] = [];
  const asked: string[] = [];
  const deps: Pick<Deps, "store" | "callModel" | "accountReader"> = {
    store: f.store,
    callModel: ((req: ModelRequest, o2?: { timeoutMs?: number }) => {
      opts.push(o2 ?? {});
      return model.fn(req, o2);
    }) as Deps["callModel"],
    accountReader:
      o.reader === "none"
        ? undefined
        : (platform, account) => {
            asked.push(`${platform}:${account.externalId}:${account.token}`);
            return o.reader === undefined ? fakeReader() : o.reader === "none" ? null : o.reader;
          },
  };
  const check = () => accountCheck(deps, f.runs.get("run-1")!, "instagram");
  const stepData = async () => {
    const s = (await f.store.listSteps("run-1")).find((x) => x.step_key === "check:account")!;
    return { step: s, data: parseAccountCheck(s.data) };
  };
  return { f, model, opts, asked, deps, check, stepData };
}

describe("accountCheck skips", () => {
  const skipped = async (h: ReturnType<typeof harness>, reason: string) => {
    expect(await h.check()).toEqual({ state: "done", block: "" });
    const { step, data } = await h.stepData();
    expect(step.status).toBe("completed");
    expect(step.agent_key).toBe("account_analyst");
    expect(data).toMatchObject({ status: "skipped", reason, platform: "instagram", findings: [] });
    expect(h.model.requests).toHaveLength(0);
    return data!;
  };

  it("not_configured when there is no reader (Meta is not set up), and the token is never read", async () => {
    const h = harness({ reader: "none" });
    await skipped(h, "not_configured");
    expect(h.f.tokenReads).toEqual([]);
  });

  it("not_configured when the reader factory gives none", async () => {
    await skipped(harness({ reader: null }), "not_configured");
  });

  it("not_configured when the analyst agent is not set up", async () => {
    const h = harness();
    h.f.store.getAgent = async () => null;
    await skipped(h, "not_configured");
  });

  it("no_account when the client has no account on that platform", async () => {
    const data = await skipped(harness({ accounts: [] }), "no_account");
    expect(data.handle).toBeNull();
  });

  it("expired when the account was already marked expired, without reading anything", async () => {
    const h = harness({ accounts: [{ ...ACCOUNT, status: "expired" }] });
    const data = await skipped(h, "expired");
    expect(data.handle).toBe("niledental");
    expect(h.asked).toEqual([]);
  });

  it("budget when the run could not afford the check", async () => {
    const h = harness({ ceiling: 0.2 });
    h.f.calls.push({ stepId: null, runId: "run-1", purpose: "run_step", model: "m", costUsd: 0.1 });
    expect(0.1 + CHECK_COST_CAP_USD).toBeGreaterThan(0.2);
    await skipped(h, "budget");
    expect(h.asked).toEqual([]);
  });

  it("does not skip for budget when the cap still fits under the ceiling", async () => {
    const h = harness({ ceiling: 0.2 });
    h.f.calls.push({ stepId: null, runId: "run-1", purpose: "run_step", model: "m", costUsd: 0.04 });
    const r = await h.check();
    expect((await h.stepData()).data?.status).toBe("checked");
    expect(r.state).toBe("done");
  });
});

describe("accountCheck", () => {
  it("reads the account, drops a finding whose number no tool gave, and keeps the rest", async () => {
    const h = harness({
      past: { instagram: [{ date: "2026-11-02", format: "Reel", topic: "Whitening myths" }] },
      replies: [
        toolTurn([["get_profile", {}], ["list_recent_posts", { limit: 10 }], ["get_past_calendar", {}]], 0.02),
        submit(
          [
            { text: "Reels average 2,400 views.", post_ids: ["17895432101234561"] },
            { text: "3 of the last 5 posts are reels.", post_ids: ["17895432101234561", "17895432101234562"] },
          ],
          0.03,
        ),
      ],
    });
    const r = await h.check();
    expect(r.state).toBe("done");
    const { step, data } = await h.stepData();
    expect(data).toMatchObject({
      status: "checked",
      reason: null,
      platform: "instagram",
      handle: "niledental",
      summary: "Reels lead the account.",
      dropped: 1,
      missing: ["Story views"],
      findings: [{ text: "3 of the last 5 posts are reels.", postIds: ["17895432101234561", "17895432101234562"] }],
      formats: [{ format: "reel", posts: 2, medianEngagement: 326 }],
    });
    expect(data!.tools.map((t) => t.name)).toEqual(["get_profile", "list_recent_posts", "get_past_calendar", "submit_findings"]);
    expect(Number.isNaN(Date.parse(data!.readAt))).toBe(false);
    // Billed once, with the summed usage, the agent's version and model.
    expect(step.cost_usd).toBeCloseTo(0.05);
    expect(step.tokens_in).toBe(200);
    expect(step.prompt_version).toBe(1);
    expect(step.model).toBe("test/model");
    expect(step.narrative).toBe("Reels lead the account.");
    expect(h.f.finishes.at(-1)!.outcome).toMatchObject({ outcome: "ok", costUsd: expect.closeTo(0.05) });
    // The reader is built from the stored token and the account's external id.
    expect(h.asked).toEqual(["instagram:17841400000000001:IGQ-secret-token"]);
    // The past calendar tool read the store.
    expect(h.model.requests[1].messages?.some((m) => m.role === "tool" && m.content.includes("Whitening myths"))).toBe(true);
  });

  it("gives the planner a block with the findings, the posting rate, the formats and the instruction", async () => {
    const h = harness();
    const r = await h.check();
    expect(r.state === "done" && r.block).toMatch(/^\n\nACCOUNT CHECK\n/);
    const block = (r as { block: string }).block;
    expect(block).toContain("Reels lead the account.");
    expect(block).toContain("1. Reels get the most likes.");
    expect(block).toMatch(/posts a week/);
    expect(block).toContain("reel");
    expect(block).toContain("Build the plan on these findings, and say in the narrative which finding each choice follows.");
  });

  it("tells the model today's date, the channel, the handle and the tool rules, in the analyst's system prompt", async () => {
    const h = harness();
    await h.check();
    const req = h.model.requests[0];
    expect(req.system).toContain("PROMPT-account_analyst");
    expect(req.system).toContain("submit_findings");
    expect(req.user).toContain("2026-12-15");
    expect(req.user).toContain("instagram");
    expect(req.user).toContain("niledental");
    expect(req.user).toContain("at most 8 tool calls");
    expect(req.tools?.map((t) => t.name)).toContain("submit_findings");
    // The token is never part of anything the model sees.
    expect(JSON.stringify(h.model.requests)).not.toContain("IGQ-secret-token");
  });

  it("marks the account expired when Meta rejects the token, and records a skipped step with the cost so far", async () => {
    const h = harness({
      reader: fakeReader({
        recentPosts: async () => {
          throw new MetaError("token", "Meta rejected the access token");
        },
      }),
      replies: [toolTurn([["get_profile", {}], ["list_recent_posts", { limit: 10 }]], 0.02)],
    });
    expect(await h.check()).toEqual({ state: "done", block: "" });
    expect(h.f.expired).toEqual(["acc-1"]);
    const { step, data } = await h.stepData();
    expect(step.status).toBe("completed");
    expect(data).toMatchObject({ status: "skipped", reason: "expired", handle: "niledental", findings: [] });
    expect(step.cost_usd).toBeCloseTo(0.02);
    expect(await h.f.store.runCost("run-1")).toBeCloseTo(0.02);
  });

  it("records a skipped step, failed, when the model gives no findings, and keeps its cost", async () => {
    const h = harness({ replies: [modelError("upstream", 0.004)] });
    expect(await h.check()).toEqual({ state: "done", block: "" });
    expect(h.f.expired).toEqual([]);
    const { step, data } = await h.stepData();
    expect(data).toMatchObject({ status: "skipped", reason: "failed" });
    expect(step.cost_usd).toBeCloseTo(0.004);
  });

  it("gives each model turn a timeout short enough that every turn and tool call fits before the step is reclaimed", async () => {
    const h = harness();
    await h.check();
    expect(h.opts.length).toBeGreaterThan(0);
    for (const o of h.opts) {
      expect(o.timeoutMs).toBeLessThan(MODEL_TIMEOUT_MS);
      expect(o.timeoutMs! * MAX_MODEL_TURNS).toBeLessThan(STALE_STEP_MINUTES * 60_000);
    }
  });

  it("fits the longest check (every turn, and every tool making two reads) inside the stale-step window", () => {
    const worst = MAX_MODEL_TURNS * CHECK_TURN_TIMEOUT_MS + MAX_TOOL_CALLS * 2 * CHECK_READ_TIMEOUT_MS;
    expect(worst).toBeLessThan(STALE_STEP_MINUTES * 60_000);
  });

  it("returns the stored block on a second call, with no new model call or token read", async () => {
    const h = harness();
    const first = await h.check();
    const calls = h.model.requests.length;
    const reads = h.f.tokenReads.length;
    expect(await h.check()).toEqual(first);
    expect(h.model.requests).toHaveLength(calls);
    expect(h.f.tokenReads).toHaveLength(reads);
  });

  it("is busy while another worker holds the step", async () => {
    const h = harness();
    await h.f.store.claimStep("run-1", "check:account", "account_analyst", [], null);
    expect(await h.check()).toEqual({ state: "busy" });
    expect(h.model.requests).toHaveLength(0);
  });

  it("is busy when the run is over (no step may start)", async () => {
    const h = harness();
    h.f.cancel("run-1");
    expect(await h.check()).toEqual({ state: "busy" });
  });

  it("goes on without a block when the step ended failed", async () => {
    const h = harness();
    const claim = await h.f.store.claimStep("run-1", "check:account", "account_analyst", [], null);
    await h.f.store.finishStep(claim!.step.id, {
      status: "failed", narrative: null, data: null, error: "refused", agentKey: "account_analyst", version: null, model: null,
      tokensIn: 0, tokensOut: 0, costUsd: null, latencyMs: 0, outcome: "refused",
    });
    // A failed step with an error that is never retried is not claimed again.
    expect(await h.check()).toEqual({ state: "done", block: "" });
    expect(h.model.requests).toHaveLength(0);
  });
});

describe("pastEntries", () => {
  const calendar = Array.from({ length: 70 }, (_, i) => ({ date: "2026-11-02", channel: "Instagram", format: "Reel", topic: `Topic ${i}` }));
  const data = { narrative: "N", data: { metrics: [], charts: [], roadmap: [], calendar, risks: [], assumptions: [], data_gaps: [] } };

  it("lists the dated entries of a saved report, at most 60", () => {
    const out = pastEntries(data);
    expect(out).toHaveLength(60);
    expect(out[0]).toEqual({ date: "2026-11-02", format: "Reel", topic: "Topic 0" });
  });

  it("reads an edited version's spec as well as a run's result", () => {
    expect(pastEntries(data.data)).toHaveLength(60);
  });

  it("is empty for a report that does not parse", () => {
    expect(pastEntries(null)).toEqual([]);
    expect(pastEntries({ narrative: "N", data: { calendar: "nope" } })).toEqual([]);
  });
});
