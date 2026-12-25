import type { WebsiteAnswers } from "@/lib/website/answers";
import type { OutputLanguage } from "@/lib/ai/contract";
import type { MetaPlatform } from "@/lib/meta/oauth";
import type { callModel } from "@/lib/ai/openrouter";
import type { AgentKind } from "@/lib/ai/schemas";
import type { CalendarSlot } from "@/lib/reports/calendar";
import type { PostField } from "@/lib/reports/calendar-options";
import type { Channel } from "@/lib/reports/channels";
import type { Provider, SystemFigures } from "@/lib/systems/figures";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { Manager } from "@/lib/runs/departments";
import type { AccountReader } from "../meta/reader";
import type { SystemError } from "../systems/http";
import type { StepError } from "./limits";
import type { EmailJob } from "./notify-email";

export type RunRow = Database["public"]["Tables"]["runs"]["Row"];
export type StepRow = Database["public"]["Tables"]["run_steps"]["Row"];
export type RunPatch = Partial<
  Pick<
    RunRow,
    | "status"
    | "context_snapshot"
    | "plan"
    | "questions"
    | "result"
    | "qa_verdict"
    | "revision_count"
    | "error_code"
    | "started_at"
    | "finished_at"
  >
>;

export type DigestFact = {
  text: string;
  source: { page: number | null; sheet: string | null; column: string | null; url: string | null };
};

export type ClientKnowledge = {
  facts: { field: string; value: unknown; source: string }[];
  documents: { id: string; fileName: string; text: string | null; digest: DigestFact[] | null }[];
  dataFiles: {
    id: string;
    fileName: string;
    kind: string;
    periodStart: string | null;
    periodEnd: string | null;
    summary: Json | null;
    preview: Json | null;
    digest: DigestFact[] | null;
  }[];
  website: { url: string; fetchedAt: string; text: string } | null;
  /** The totals of the connected CRM or ERP, with when they were read. */
  systems: { figures: SystemFigures; readAt: string }[];
};

export type AgentConfig = {
  key: string;
  kind: AgentKind;
  model: string;
  maxTokens: number;
  temperature: number;
  active: boolean;
  body: string;
  version: number;
};

export type DeliverableType = { key: string; nameEn: string; coreAgents: string[]; optionalAgents: string[]; /** Managers the deliverable needs whoever is on the team. */ managers: Manager[]; active: boolean };

export type StepOutcome = {
  status: "completed" | "failed" | "incomplete";
  narrative: string | null;
  data: unknown;
  error: StepError | null;
  agentKey: string;
  version: number | null;
  model: string | null; // null when no model call was made
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  latencyMs: number;
  outcome: string;
};

export type DigestSource = {
  digestId: string;
  kind: "document" | "data_file" | "website";
  /** The website's address for a website. */
  fileName: string;
  text: string | null;
  summary: Json | null;
  preview: Json | null;
  /** The language asked for; without one the source's own is used. */
  language?: OutputLanguage | null;
};

export type DigestRecord = {
  /** "pending" logs a failed attempt that the host will retry. */
  status: "ok" | "failed" | "pending";
  /** Sourced facts, or for a website the profile answers. */
  facts: DigestFact[] | WebsiteAnswers | null;
  language: OutputLanguage | null;
  model: string | null;
  error: string | null;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  latencyMs: number;
};

export interface RunStore {
  getRun(id: string): Promise<RunRow | null>;
  loadKnowledge(clientId: string): Promise<ClientKnowledge>;
  /** The agent with its active prompt version, or null when unknown or without one. */
  getAgent(key: string): Promise<AgentConfig | null>;
  /** Keys of the active specialist agents. */
  listSpecialists(): Promise<string[]>;
  getDeliverableType(key: string): Promise<DeliverableType | null>;
  /**
   * `claimed` is true only when this call started a new attempt. Null when the run is
   * cancelled or finished, so no step may start.
   */
  claimStep(
    runId: string,
    stepKey: string,
    agentKey: string,
    dependsOn: string[],
    task: string | null,
  ): Promise<{ step: StepRow; claimed: boolean } | null>;
  finishStep(stepId: string, outcome: StepOutcome): Promise<void>;
  updateRun(runId: string, patch: RunPatch): Promise<void>;
  /** Puts a calendar that passed its check on the Content board as drafts, once. Returns how many. */
  sendCalendar(runId: string): Promise<number>;
  runCost(runId: string): Promise<number>;
  listSteps(runId: string): Promise<StepRow[]>;
  getDigestSource(digestId: string): Promise<DigestSource | null>;
  recordDigest(digestId: string, rec: DigestRecord): Promise<void>;
  /**
   * The job queue (worker_* RPCs). Every claim returns a lease token; renewing and releasing
   * need it, so a pass that lost its lease can never touch the new holder's lease.
   */
  claimRun(leaseSeconds: number): Promise<{ runId: string; token: string } | null>;
  /** False when the lease is lost: the pass must stop. */
  renewRun(runId: string, token: string, leaseSeconds: number): Promise<boolean>;
  /** Returns "stalled" or "worker_error" when this release failed the run. */
  releaseRun(runId: string, token: string, delaySeconds: number, crashed: boolean): Promise<string | null>;
  housekeeping(): Promise<{ expiredRuns: number; failedDigests: number }>;
  claimDigest(leaseSeconds: number): Promise<{ digestId: string; attempt: number; token: string } | null>;
  renewDigest(digestId: string, token: string, leaseSeconds: number): Promise<boolean>;
  releaseDigest(digestId: string, token: string, delaySeconds: number): Promise<void>;
  /** Run emails waiting to be sent (each claim counts an attempt); false from the mailer leaves them for a retry. */
  claimNotificationEmails(limit: number): Promise<EmailJob[]>;
  markNotificationEmailed(id: string): Promise<void>;
  /** The client's connected account on a platform with its token (service role only), or null when there is none. */
  getAccountToken(
    clientId: string,
    platform: MetaPlatform,
  ): Promise<{ id: string; externalId: string; handle: string; status: "connected" | "expired"; token: string } | null>;
  /** Meta rejected the token: the account needs connecting again. */
  markAccountExpired(id: string): Promise<void>;
  /** Gives the database the app secret (kept in Vault), so that it files only deletion requests Meta signed. */
  setMetaSecret(secret: string): Promise<void>;
  /** Pending Meta data-deletion requests, oldest first. */
  claimMetaDeletions(limit: number): Promise<{ id: string; signedRequest: string }[]>;
  /** A null user marks the request invalid (returns 0); otherwise that Meta user's accounts are deleted and counted. A request no longer pending returns 0. */
  finishMetaDeletion(id: string, metaUserId: string | null): Promise<number>;
  /** Deletes the Page choices nobody finished (their Page tokens go with them) and returns how many. */
  clearExpiredChoices(): Promise<number>;
  /**
   * Takes a connected CRM or ERP to read: the given one, or the one that has waited longest. `secret` is
   * {"key","login"} from Vault. Null when it is taken, gone or none is due.
   */
  claimSystem(id: string | null, leaseSeconds: number): Promise<{
    id: string;
    clientId: string;
    provider: Provider;
    address: string | null;
    database: string | null;
    secret: string;
    token: string;
  } | null>;
  /** Records the totals or the reason there are none. False when the claim no longer holds: nothing was kept. */
  finishSystem(id: string, token: string, figures: SystemFigures | null, error: SystemError | null): Promise<boolean>;
  /** The client's connections that work and whose figures are over a day old. */
  staleSystems(clientId: string): Promise<string[]>;
  /** Reminds people of keys about to expire, and returns how many. */
  systemReminders(): Promise<number>;
  /** The newest other finished content calendar for this client and channel, at its newest version (60 entries at most). */
  pastCalendar(clientId: string, channel: string, excludeRunId: string): Promise<{ date: string; format: string; topic: string }[]>;
}

export type PlanCheck = { specialists: string[]; core: string[]; requested: string[]; /** When set, steps for any other agent are dropped from the Director's plan. */ allowed?: string[]; /** Agents another manager briefs: a step may wait for one, but may not plan it. */ others?: string[]; /** A manager with nobody to brief: a plan without steps is right. */ mayBeEmpty?: boolean };

export type StepSpec = {
  runId: string;
  stepKey: string;
  agentKey: string;
  task: string | null;
  dependsOn: string[];
  userMessage: string;
  kind: AgentKind;
  language: OutputLanguage;
  /** Planner steps only: the rules the plan must satisfy. */
  planCheck?: PlanCheck;
  /** Calendar writer: the posts this batch must answer. */
  calendarSlots?: CalendarSlot[];
  /** Calendar writer: the parts of each post to write, when the calendar asked for only some. */
  calendarFields?: PostField[];
  /** Calendar writer: the channel the posts are for, and for an article its length and language. */
  channel?: Channel | null;
  words?: number | null;
  postLanguage?: "ar" | "en" | null;
  /** Specialists: the first two attempts must come back with figures and something to draw. */
  requireVisuals?: boolean;
  /** The final writer: what is missing from its answer. A short answer is sent back once, never more. */
  reportCheck?: (data: unknown) => string[];
};

export type StepResult =
  | { status: "completed"; narrative: string | null; data: unknown }
  | { status: "retry"; error: StepError }
  | { status: "failed"; error: StepError }
  | { status: "busy" };

export interface StepRunner {
  runSpecialists(specs: StepSpec[]): Promise<StepResult[]>;
}

export type Deps = {
  store: RunStore;
  callModel: typeof callModel;
  runner: StepRunner;
  /** "pending" means the host resumes the run later (the local runner). */
  waitForAnswers(runId: string): Promise<"answered" | "timeout" | "pending">;
  /** True when the host is stopping or lost the run's lease: stop at the next stage. */
  shouldStop?: () => boolean;
  /** Brings the client's sales figures up to date before the run takes its picture of the client. Never throws, never takes long. */
  refreshSystems?: (clientId: string) => Promise<void>;
  /** A reader for a connected account, or null (or absent) when Meta is not set up: the account check is skipped. */
  accountReader?: (platform: MetaPlatform, account: { externalId: string; token: string }) => AccountReader | null;
};
