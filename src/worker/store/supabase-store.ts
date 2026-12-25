import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { AgentKind } from "@/lib/ai/schemas";
import { isManager } from "@/lib/runs/departments";
import { type Provider, readFigures } from "@/lib/systems/figures";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { ClientKnowledge, DigestFact, RunStore } from "../core/types";
import type { WorkerEnv } from "../env";
import { pastEntries } from "./past-calendar";

type Db = SupabaseClient<Database>;

function fail(where: string, error: { message: string }): never {
  throw new Error(`worker store ${where}: ${error.message}`);
}

const factsOf = (v: unknown): DigestFact[] | null => (Array.isArray(v) ? (v as DigestFact[]) : null);

// RunStore over Postgres with the service role. Reads use the service role's select grants;
// every write goes through a worker_* RPC.
export function createSupabaseStore(env: WorkerEnv): RunStore {
  const db: Db = createClient<Database>(env.supabaseUrl, env.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return {
    async getRun(id) {
      const { data, error } = await db.from("runs").select("*").eq("id", id).maybeSingle();
      if (error) fail("getRun", error);
      return data;
    },

    async loadKnowledge(clientId): Promise<ClientKnowledge> {
      const [f, d, df, dg, w, sys] = await Promise.all([
        db.from("client_facts").select("field, value, source").eq("client_id", clientId),
        db
          .from("client_documents")
          .select("id, file_name, text_content")
          .eq("client_id", clientId)
          .eq("parse_status", "parsed")
          .order("created_at"),
        db
          .from("client_data_files")
          .select("id, file_name, kind, period_start, period_end, summary, parsed_preview")
          .eq("client_id", clientId)
          .eq("parse_status", "parsed")
          .order("created_at"),
        db.from("digests").select("document_id, data_file_id, facts").eq("client_id", clientId).eq("status", "ok"),
        db
          .from("website_snapshots")
          .select("url, fetched_at, text_content")
          .eq("client_id", clientId)
          .eq("status", "ok")
          .order("fetched_at", { ascending: false })
          .limit(1),
        db.from("client_systems").select("provider, figures, figures_at").eq("client_id", clientId).order("provider"),
      ]);
      if (f.error) fail("loadKnowledge.facts", f.error);
      if (d.error) fail("loadKnowledge.documents", d.error);
      if (df.error) fail("loadKnowledge.dataFiles", df.error);
      if (dg.error) fail("loadKnowledge.digests", dg.error);
      if (w.error) fail("loadKnowledge.website", w.error);
      if (sys.error) fail("loadKnowledge.systems", sys.error);
      const digests = dg.data ?? [];
      const site = w.data?.[0];
      return {
        facts: (f.data ?? []).map((r) => ({ field: r.field, value: r.value, source: r.source })),
        documents: (d.data ?? []).map((r) => ({
          id: r.id,
          fileName: r.file_name,
          text: r.text_content,
          digest: factsOf(digests.find((g) => g.document_id === r.id)?.facts),
        })),
        dataFiles: (df.data ?? []).map((r) => ({
          id: r.id,
          fileName: r.file_name,
          kind: r.kind,
          periodStart: r.period_start,
          periodEnd: r.period_end,
          summary: r.summary,
          preview: r.parsed_preview,
          digest: factsOf(digests.find((g) => g.data_file_id === r.id)?.facts),
        })),
        website: site?.text_content ? { url: site.url, fetchedAt: site.fetched_at, text: site.text_content } : null,
        systems: (sys.data ?? []).flatMap((r) => {
          const figures = readFigures(r.figures);
          return figures && r.figures_at ? [{ figures, readAt: r.figures_at }] : [];
        }),
      };
    },

    async getAgent(key) {
      const { data: a, error } = await db.from("agents").select("*").eq("key", key).maybeSingle();
      if (error) fail("getAgent", error);
      if (!a || a.active_version == null) return null;
      const { data: v, error: e2 } = await db
        .from("prompt_versions")
        .select("body, version")
        .eq("agent_key", key)
        .eq("version", a.active_version)
        .maybeSingle();
      if (e2) fail("getAgent.version", e2);
      if (!v) return null;
      return {
        key: a.key,
        kind: a.kind as AgentKind,
        model: a.model,
        maxTokens: a.max_tokens,
        temperature: Number(a.temperature),
        active: a.active,
        body: v.body,
        version: v.version,
      };
    },

    async listSpecialists() {
      const { data, error } = await db
        .from("agents")
        .select("key")
        .eq("kind", "specialist")
        .eq("active", true)
        .order("sort_order");
      if (error) fail("listSpecialists", error);
      return (data ?? []).map((r) => r.key);
    },

    async getDeliverableType(key) {
      const { data, error } = await db.from("deliverable_types").select("*").eq("key", key).maybeSingle();
      if (error) fail("getDeliverableType", error);
      return data ? { key: data.key, nameEn: data.name_en, coreAgents: data.core_agents, optionalAgents: data.optional_agents, managers: data.managers.filter(isManager), active: data.active } : null;
    },

    async claimStep(runId, stepKey, agentKey, dependsOn, task) {
      const { data, error } = await db.rpc("worker_claim_step", {
        _run: runId,
        _step_key: stepKey,
        _agent: agentKey,
        _depends: dependsOn,
        _task: task as string,
      });
      if (error) {
        // The run was cancelled or finished: no step may start.
        if (error.message.includes("GP:invalid_input")) return null;
        fail("claimStep", error);
      }
      const claim = data?.[0];
      if (!claim) fail("claimStep", { message: "no step returned" });
      const { data: row, error: e2 } = await db.from("run_steps").select("*").eq("id", claim.step_id).single();
      if (e2) fail("claimStep.read", e2);
      return { step: row, claimed: claim.claimed };
    },

    async finishStep(stepId, o) {
      const { error } = await db.rpc("worker_finish_step", {
        _step: stepId,
        _status: o.status,
        _narrative: o.narrative as string,
        _data: (o.data ?? null) as Json,
        _error: o.error as string,
        _agent: o.agentKey,
        _version: o.version as number,
        _model: o.model as string,
        _tokens_in: o.tokensIn,
        _tokens_out: o.tokensOut,
        _cost: o.costUsd as number,
        _latency: o.latencyMs,
        _outcome: o.outcome,
      });
      if (error) fail("finishStep", error);
    },

    async updateRun(runId, patch) {
      const { error } = await db.rpc("worker_update_run", { _run: runId, _patch: patch as Json });
      if (error) fail("updateRun", error);
    },

    async sendCalendar(runId) {
      const { data, error } = await db.rpc("worker_send_calendar", { _run: runId });
      if (error) fail("sendCalendar", error);
      return data ?? 0;
    },

    async runCost(runId) {
      const { data, error } = await db.from("ai_calls").select("cost_usd").eq("run_id", runId);
      if (error) fail("runCost", error);
      return (data ?? []).reduce((s, r) => s + Number(r.cost_usd ?? 0), 0);
    },

    async listSteps(runId) {
      const { data, error } = await db.from("run_steps").select("*").eq("run_id", runId).order("started_at");
      if (error) fail("listSteps", error);
      return data ?? [];
    },

    async getDigestSource(digestId) {
      const { data: g, error } = await db
        .from("digests")
        .select("id, document_id, data_file_id, snapshot_id, language")
        .eq("id", digestId)
        .maybeSingle();
      if (error) fail("getDigestSource", error);
      if (!g) return null;
      if (g.snapshot_id) {
        const { data: site, error: e1 } = await db.from("website_snapshots").select("url, text_content").eq("id", g.snapshot_id).single();
        if (e1) fail("getDigestSource.website", e1);
        const language = g.language === "ar" || g.language === "en" ? g.language : null;
        return { digestId, kind: "website", fileName: site.url, text: site.text_content, summary: null, preview: null, language };
      }
      if (g.document_id) {
        const { data: doc, error: e2 } = await db
          .from("client_documents")
          .select("file_name, text_content")
          .eq("id", g.document_id)
          .single();
        if (e2) fail("getDigestSource.document", e2);
        return { digestId, kind: "document", fileName: doc.file_name, text: doc.text_content, summary: null, preview: null };
      }
      const { data: file, error: e3 } = await db
        .from("client_data_files")
        .select("file_name, summary, parsed_preview")
        .eq("id", g.data_file_id as string)
        .single();
      if (e3) fail("getDigestSource.dataFile", e3);
      return {
        digestId,
        kind: "data_file",
        fileName: file.file_name,
        text: null,
        summary: file.summary,
        preview: file.parsed_preview,
      };
    },

    async claimRun(leaseSeconds) {
      const { data, error } = await db.rpc("worker_claim_run", { _lease_seconds: leaseSeconds });
      if (error) fail("claimRun", error);
      const row = data?.[0];
      return row ? { runId: row.run_id, token: row.lease_token } : null;
    },

    async renewRun(runId, token, leaseSeconds) {
      const { data, error } = await db.rpc("worker_renew_run", { _run: runId, _token: token, _lease_seconds: leaseSeconds });
      if (error) fail("renewRun", error);
      return data === true;
    },

    async releaseRun(runId, token, delaySeconds, crashed) {
      const { data, error } = await db.rpc("worker_release_run", {
        _run: runId,
        _token: token,
        _delay_seconds: delaySeconds,
        _crashed: crashed,
      });
      if (error) fail("releaseRun", error);
      return data ?? null;
    },

    async housekeeping() {
      const { data, error } = await db.rpc("worker_housekeeping");
      if (error) fail("housekeeping", error);
      const r = (data ?? {}) as { expired_runs?: number; failed_digests?: number };
      return { expiredRuns: Number(r.expired_runs ?? 0), failedDigests: Number(r.failed_digests ?? 0) };
    },

    async claimDigest(leaseSeconds) {
      const { data, error } = await db.rpc("worker_claim_digest", { _lease_seconds: leaseSeconds });
      if (error) fail("claimDigest", error);
      const row = data?.[0];
      return row ? { digestId: row.digest_id, attempt: row.attempt, token: row.lease_token } : null;
    },

    async renewDigest(digestId, token, leaseSeconds) {
      const { data, error } = await db.rpc("worker_renew_digest", {
        _digest: digestId,
        _token: token,
        _lease_seconds: leaseSeconds,
      });
      if (error) fail("renewDigest", error);
      return data === true;
    },

    async releaseDigest(digestId, token, delaySeconds) {
      const { error } = await db.rpc("worker_release_digest", {
        _digest: digestId,
        _token: token,
        _delay_seconds: delaySeconds,
      });
      if (error) fail("releaseDigest", error);
    },

    async claimNotificationEmails(limit) {
      const { data, error } = await db.rpc("worker_claim_notification_emails", { _limit: limit });
      if (error) fail("claimNotificationEmails", error);
      return (data ?? []).map((r) => ({
        id: r.id,
        toEmail: r.to_email,
        locale: r.locale === "ar" ? ("ar" as const) : ("en" as const),
        kind: r.kind,
        runId: r.run_id ?? null,
        agencyId: r.agency_id,
        clientName: r.client_name ?? "",
        typeNameEn: r.type_name_en ?? "",
        typeNameAr: r.type_name_ar ?? "",
        runStatus: r.run_status ?? "",
        clientId: r.client_id ?? null,
        contactName: r.contact_name ?? "",
        approved: r.approved,
        changes: r.changes,
        unanswered: r.unanswered,
        waiting: r.waiting,
        previewStatus: r.preview_status ?? null,
        month: r.month ?? null,
      }));
    },

    async markNotificationEmailed(id) {
      const { error } = await db.rpc("worker_mark_notification_emailed", { _id: id });
      if (error) fail("markNotificationEmailed", error);
    },

    async getAccountToken(clientId, platform) {
      const { data, error } = await db.rpc("worker_account_token", { _client: clientId, _platform: platform });
      if (error) fail("getAccountToken", error);
      const row = data?.[0];
      return row
        ? {
            id: row.account_id,
            externalId: row.external_id,
            handle: row.handle,
            status: row.status === "expired" ? ("expired" as const) : ("connected" as const),
            token: row.token,
          }
        : null;
    },

    async markAccountExpired(id) {
      const { error } = await db.rpc("worker_mark_account_expired", { _id: id });
      if (error) fail("markAccountExpired", error);
    },

    async setMetaSecret(secret) {
      const { error } = await db.rpc("worker_set_meta_secret", { _secret: secret });
      if (error) fail("setMetaSecret", error);
    },

    async claimMetaDeletions(limit) {
      const { data, error } = await db.rpc("worker_claim_meta_deletions", { _limit: limit });
      if (error) fail("claimMetaDeletions", error);
      return (data ?? []).map((r) => ({ id: r.id, signedRequest: r.signed_request }));
    },

    async finishMetaDeletion(id, metaUserId) {
      const { data, error } = await db.rpc("worker_finish_meta_deletion", {
        _id: id,
        _meta_user_id: metaUserId ?? "", // the generated types have no null argument; a blank user means invalid
      });
      if (error) fail("finishMetaDeletion", error);
      return Number(data ?? 0);
    },

    async clearExpiredChoices() {
      const { data, error } = await db.rpc("worker_clear_expired_choices");
      if (error) fail("clearExpiredChoices", error);
      return Number(data ?? 0);
    },

    async claimSystem(id, leaseSeconds) {
      // The generated types do not know that a function takes null: without an id, the next one due.
      const { data, error } = await db.rpc("worker_claim_system", { _id: id as string, _lease_seconds: leaseSeconds });
      if (error) fail("claimSystem", error);
      const r = data?.[0];
      if (!r) return null;
      return { id: r.id, clientId: r.client_id, provider: r.provider as Provider, address: r.address, database: r.database, secret: r.secret, token: r.token };
    },

    async finishSystem(id, token, figures, error) {
      const { data, error: e } = await db.rpc("worker_finish_system", {
        _id: id,
        _token: token,
        _figures: figures as unknown as Json,
        _error: error as string,
      });
      if (e) fail("finishSystem", e);
      return data === true;
    },

    async staleSystems(clientId) {
      const { data, error } = await db
        .from("client_systems")
        .select("id")
        .eq("client_id", clientId)
        .in("status", ["connected", "checking"])
        .or(`figures_at.is.null,figures_at.lt.${new Date(Date.now() - 86_400_000).toISOString()}`);
      if (error) fail("staleSystems", error);
      return (data ?? []).map((r) => r.id);
    },

    async systemReminders() {
      const { data, error } = await db.rpc("worker_system_reminders");
      if (error) fail("systemReminders", error);
      return Number(data ?? 0);
    },

    async pastCalendar(clientId, channel, excludeRunId) {
      const { data: run, error } = await db
        .from("runs")
        .select("id, result")
        .eq("client_id", clientId)
        .eq("type_key", "content_calendar")
        .eq("status", "completed")
        .eq("options->>channel", channel)
        .neq("id", excludeRunId)
        .order("finished_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) fail("pastCalendar", error);
      if (!run) return [];
      // Version 1 is the run's own result; an agency's edits are later rows.
      const { data: edit, error: e2 } = await db
        .from("report_versions")
        .select("data")
        .eq("run_id", run.id)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (e2) fail("pastCalendar.version", e2);
      return pastEntries(edit ? edit.data : (run.result as { data?: unknown } | null)?.data);
    },

    async recordDigest(digestId, r) {
      const { error } = await db.rpc("worker_record_digest", {
        _digest: digestId,
        _status: r.status,
        _facts: r.facts as unknown as Json,
        _language: r.language as string,
        _model: r.model as string,
        _error: r.error as string,
        _tokens_in: r.tokensIn,
        _tokens_out: r.tokensOut,
        _cost: r.costUsd as number,
        _latency: r.latencyMs,
      });
      if (error) fail("recordDigest", error);
    },
  };
}
