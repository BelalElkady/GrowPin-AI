import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { type PreviewRow, waitForPreview } from "./wait-previews";
import { expect, type Page, chromium } from "@playwright/test";

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

export async function signUp(
  page: Page,
  o: { name: string; email: string; password: string; locale?: string },
) {
  await page.goto(`/${o.locale ?? "en"}/sign-up`);
  await page.locator("#fullName").fill(o.name);
  await page.locator("#email").fill(o.email);
  await page.locator("#password").fill(o.password);
  await page.getByTestId("auth-submit").click();
}

export async function signIn(
  page: Page,
  o: { email: string; password: string; locale?: string; next?: string },
) {
  const q = o.next ? `?next=${encodeURIComponent(o.next)}` : "";
  await page.goto(`/${o.locale ?? "en"}/sign-in${q}`);
  await page.locator("#email").fill(o.email);
  await page.locator("#password").fill(o.password);
  await page.getByTestId("auth-submit").click();
}

// The link to this site's /auth/confirm in the newest email the LOCAL stack sent to `email` (Mailpit).
export async function emailedLink(email: string): Promise<string> {
  const mailpit = process.env.MAILPIT_URL ?? "http://127.0.0.1:55324";
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const search = await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).then((r) => r.json());
    const id = search.messages?.[0]?.ID;
    if (id) {
      const msg = await fetch(`${mailpit}/api/v1/message/${id}`).then((r) => r.json());
      const href = /href="([^"]*\/auth\/confirm[^"]*)"/.exec(msg.HTML)?.[1];
      if (href) return href.replace(/&amp;/g, "&");
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email for ${email}`);
}

export async function createAgency(
  page: Page,
  o: { name: string; country?: string; locale?: string },
): Promise<string> {
  await page.goto(`/${o.locale ?? "en"}/app/new-agency`);
  await page.locator("#agencyName").fill(o.name);
  if (o.country) {
    await page.getByTestId("country-select").click();
    await page.getByRole("option", { name: o.country }).click();
  }
  await page.getByTestId("create-agency-submit").click();
  // A new agency opens on its first project; the specs start from its home page.
  await page.waitForURL(/\/app\/[0-9a-f-]{36}\/projects\/new$/);
  const id = page.url().split("/").at(-3)!;
  await page.goto(`/${o.locale ?? "en"}/app/${id}`);
  return id;
}

export async function signOut(page: Page) {
  await page.getByTestId("user-menu").click();
  await page.getByTestId("sign-out").click();
  await page.waitForURL(/\/sign-in/);
}

// Opens the invite dialog on the team page, invites `email` and returns the
// link shown in the dialog. Assumes the caller is a signed-in manager.
export async function inviteMember(
  page: Page,
  o: { agencyId: string; email: string; role: string; locale?: string },
): Promise<string> {
  await page.goto(`/${o.locale ?? "en"}/app/${o.agencyId}/team`);
  await page.getByTestId("invite-open").click();
  await page.locator("#inviteEmail").fill(o.email);
  await page.getByTestId("invite-role").click();
  await page.getByTestId(`role-option-${o.role}`).click();
  await page.getByTestId("invite-submit").click();
  const link = await page.getByTestId("invite-link").inputValue();
  await page.getByTestId("invite-done").click();
  return link;
}

// Assumes the user is signed in: opens the invite link and accepts it.
export async function acceptInvite(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await page.getByTestId("invite-accept").click();
  await page.waitForURL(/\/app\/[0-9a-f-]{36}$/);
}

// Test only: finishes the guided setup of a project on the LOCAL stack, with every agent on its team
// and its facts left as they are. e2e/project-setup.spec.ts goes through the real screens.
// The website is set here and not typed, because the setup would start reading it.
export function finishSetupForTest(projectId: string, website?: string): void {
  if (!/^[0-9a-f-]{36}$/.test(projectId) || (website && !/^https?:\/\/[a-z0-9.:/-]+$/.test(website))) throw new Error("bad input");
  const sql = `update public.clients set setup_completed_at = now(), setup_step = 8${website ? `, website = '${website}'` : ""} where id = '${projectId}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: answers what every deliverable asks before it starts ("I don't have this" for all but the
// currency), so specs that are not about those questions start a run in one step.
export function answerInputsForTest(projectId: string): void {
  if (!/^[0-9a-f-]{36}$/.test(projectId)) throw new Error("bad input");
  const sql = `insert into public.client_facts (agency_id, client_id, field, value, source, contributed_by)
    select c.agency_id, c.id, v.f, v.v::jsonb, v.s::public.fact_source, c.created_by from public.clients c,
      (values ('currency', '"EGP"', 'client_provided'), ('plan_period', null, 'missing'), ('target', null, 'missing'), ('budget', null, 'missing'),
              ('sales_cycle', null, 'missing'), ('sales_process', null, 'missing')) v(f, v, s)
     where c.id = '${projectId}' on conflict (client_id, field) do nothing`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: assigns a member to a project on the LOCAL stack. An unfinished project has no screen for it.
export function assignForTest(projectId: string, email: string): void {
  if (!/^[0-9a-f-]{36}$/.test(projectId) || !/^[a-z0-9._-]+@example\.com$/.test(email)) throw new Error("bad input");
  const sql = `insert into public.client_members (client_id, user_id, agency_id) select c.id, u.id, c.agency_id from public.clients c, auth.users u where c.id = '${projectId}' and u.email = '${email}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Creates a project through the first setup step, finishes its setup, and returns its page URL.
export async function createClient(
  page: Page,
  agencyId: string,
  name: string,
  website?: string,
): Promise<string> {
  await page.goto(`/en/app/${agencyId}/projects/new`);
  await page.locator("#clientName").fill(name);
  await page.locator("#projectCountry").selectOption("EG");
  await page.getByTestId("setup-next").click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}\/setup\?step=business$/);
  const projectUrl = page.url().split("/setup")[0]!;
  finishSetupForTest(projectUrl.split("/").pop()!, website);
  await page.goto(projectUrl);
  await expect(page.getByTestId("client-name")).toHaveText(name);
  return page.url();
}

// Test only: makes an existing user a platform admin on the LOCAL stack (the local Postgres container), as the service role has no grant on platform_admins. Never imported by src/.
export async function grantPlatformAdmin(email: string): Promise<void> {
  if (!/^[a-z0-9._-]+@example\.com$/.test(email)) throw new Error("refusing a non-test email");
  const sql = `insert into public.platform_admins (user_id) select id from auth.users where email = '${email}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-c", sql], {
    encoding: "utf8",
  });
}

let localServiceKey: string | null = null;

const LOCAL_URL = "http://127.0.0.1:55321";

function serviceKey(): string {
  if (!localServiceKey) {
    const status = execSync("npx supabase status -o env", { encoding: "utf8" });
    localServiceKey = /^SERVICE_ROLE_KEY="?([^"\r\n]+)"?/m.exec(status)?.[1] ?? null;
    if (!localServiceKey) throw new Error("no local service role key");
  }
  return localServiceKey;
}

// Test only: a client with the service role on the LOCAL stack, to set up and look at Storage.
export function localServiceClient() {
  return createSupabaseClient(LOCAL_URL, serviceKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

// Test only: makes stored objects look old enough for the orphan sweep, on the LOCAL stack.
export function ageObjectsForTest(bucket: "work-files" | "approval-previews", names: string[]): void {
  if (!names.every((n) => /^[0-9a-f/-]+\.[a-z0-9]+$/.test(n))) throw new Error("bad input");
  const sql = `update storage.objects set created_at = now() - interval '2 hours' where bucket_id = '${bucket}' and name in (${names.map((n) => `'${n}'`).join(",")})`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: runs a job with the local runner (scripts/run-local-job.ts) against the LOCAL stack
// and the fake model, and returns the state it printed ("done", "waiting", ...). For "previews" the
// link's own state is returned once it has settled ("ready", "failed" or "retry"): another process
// may have claimed it.
export function runLocalJob(kind: "run" | "digest" | "pdf" | "previews" | "system", id: string): string {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("bad id");
  if (kind !== "previews") return runScript(kind, id);
  const drain = () => {
    const unlock = lockPreviewQueue();
    try {
      runScript(kind, id);
    } finally {
      unlock();
    }
  };
  return waitForPreview({ drain, read: () => previewRow(id) });
}

// The service role has no access to the table, so this reads it as the database owner.
function previewRow(id: string): PreviewRow | null {
  const sql =
    "select preview_status, (withdrawn_at is not null or expired_at is not null)::int, (previews_deleted_at is not null)::int, " +
    `coalesce(lease_until > now(), false)::int from public.approval_links where id = '${id}'`;
  const out = execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-tA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim();
  if (!out) return null;
  const [status, ended, cleared, delayed] = out.split("|");
  return { status: status!, ended: ended === "1", cleared: cleared === "1", delayed: delayed === "1" };
}

function runScript(kind: string, id: string): string {
  const out = execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "scripts/run-local-job.ts", kind, id], {
    encoding: "utf8",
    env: {
      ...process.env,
      SUPABASE_URL: LOCAL_URL,
      SUPABASE_SERVICE_ROLE_KEY: serviceKey(),
      AI_FAKE_TRANSPORT: "1",
      // The same test Meta app as the e2e web server, answered by e2e/fixtures/meta-server.mjs.
      META_APP_ID: "test-app",
      META_APP_SECRET: "test-secret",
      META_FAKE_BASE_URL: "http://127.0.0.1:3998",
      // The pretend HubSpot of e2e/fixtures/systems-server.mjs, which the guard lets through by name.
      HUBSPOT_FAKE_BASE_URL: "http://127.0.0.1:3997/hubspot",
      WEBSITE_FETCH_ALLOW_HOSTS: "127.0.0.1:3997",
      // Only the pdf job uses these: the browser Playwright installed, and the e2e web server.
      CHROMIUM_PATH: chromium.executablePath(),
      PDF_BASE_URL: "http://localhost:3000",
    },
  });
  return out.trim().split("\n").pop()!.trim();
}

// Test only: applies a provider-neutral subscription state on the LOCAL stack, the way the billing
// worker will (as the database owner, because the service role is not available in the browser tests).
export function applySubscriptionForTest(o: {
  agencyId: string;
  plan: string;
  status: "active" | "past_due" | "canceled";
  periodEndDays: number;
  graceDays?: number;
}): void {
  if (!/^[0-9a-f-]{36}$/.test(o.agencyId) || !/^[a-z_]+$/.test(o.plan)) throw new Error("bad input");
  const grace = o.graceDays == null ? "null" : `now() + interval '${Math.trunc(o.graceDays)} days'`;
  const sql =
    `select public.worker_apply_subscription('manual', 'e2e-' || '${o.agencyId}', '${o.agencyId}', '${o.plan}', '${o.status}', ` +
    `now() - interval '20 days', now() + interval '${Math.trunc(o.periodEndDays)} days', false, ${grace})`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-c", sql], { encoding: "utf8" });
}

// Test only: records a worker heartbeat on the LOCAL stack, as the real worker does every 30 s.
export function heartbeatForTest(): void {
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-c", "select public.worker_heartbeat('e2e-worker', now())"], { encoding: "utf8" });
}

// Test only: makes a finished run look like one whose QA step ran out of tokens, on the LOCAL stack
// (triggers are switched off for this one statement because finished runs are normally frozen).
export function failRunAtQaForTest(runId: string): void {
  if (!/^[0-9a-f-]{36}$/.test(runId)) throw new Error("bad id");
  const sql =
    "set session_replication_role = replica; " +
    `update public.run_steps set status = 'incomplete', attempt = 3, error_code = 'truncated', narrative = null, data = null where run_id = '${runId}' and step_key = 'qa'; ` +
    `update public.runs set status = 'failed', error_code = 'truncated', result = null, qa_verdict = null where id = '${runId}';`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: marks one step of a finished run as failed (and the run with it) on the LOCAL stack.
export function failStepForTest(runId: string, stepKey: string): void {
  if (!/^[0-9a-f-]{36}$/.test(runId) || !/^[a-z0-9_:]+$/.test(stepKey)) throw new Error("bad input");
  const sql =
    "set session_replication_role = replica; " +
    `update public.run_steps set status = 'failed', error_code = 'upstream', narrative = null, data = null where run_id = '${runId}' and step_key = '${stepKey}'; ` +
    `update public.runs set status = 'failed', error_code = 'upstream', result = null, qa_verdict = null where id = '${runId}';`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: puts a post in a status on the LOCAL stack without a client link, for tests about
// something else. 'posted' passes through 'approved', the only status the database lets it come from.
export function setPostStatusForTest(postId: string, status: "draft" | "with_client" | "approved" | "posted"): void {
  if (!/^[0-9a-f-]{36}$/.test(postId) || !/^[a-z_]+$/.test(status)) throw new Error("bad input");
  const sql =
    (status === "posted" ? `update public.posts set status = 'approved' where id = '${postId}'; ` : "") +
    `update public.posts set status = '${status}' where id = '${postId}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: every spec shares one preview queue, and a "previews" job works through all of it. While this is
// held, no other test process runs one. Call what it returns to let them go on. A lock left by a test
// process that died is taken over after a minute.
export function lockPreviewQueue(): () => void {
  const path = join(tmpdir(), "growpin-e2e-preview-queue.lock");
  const giveUp = Date.now() + 90_000;
  for (;;) {
    try {
      mkdirSync(path);
      return () => rmSync(path, { recursive: true, force: true });
    } catch (e) {
      if (Date.now() > giveUp) throw e;
    }
    const since = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (since !== undefined && Date.now() - since > 60_000) rmSync(path, { recursive: true, force: true });
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
}

// Test only: keeps a link's designs unprepared until they are released: the queue skips a lease that has not
// ended. Make the link and hold it under lockPreviewQueue, or another spec's job may prepare them first.
export function holdPreviewsForTest(linkId: string, hold: boolean): void {
  if (!/^[0-9a-f-]{36}$/.test(linkId)) throw new Error("bad input");
  const sql = `update public.approval_links set lease_until = ${hold ? "now() + interval '10 minutes'" : "null"} where id = '${linkId}' and preview_status = 'queued'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: makes an approval link look as if it was sent some days ago, on the LOCAL stack.
export function ageApprovalLinkForTest(linkId: string, days: number): void {
  if (!/^[0-9a-f-]{36}$/.test(linkId)) throw new Error("bad input");
  const sql = `update public.approval_links set created_at = created_at - interval '${Math.trunc(days)} days' where id = '${linkId}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// What a re-run does to a calendar, without running one: the run holds its next calendar. With
// `mixed`, its entries also lose their channel, as in calendars made before channels.
export function changeCalendarForTest(runId: string, change: "rewritten" | "mixed"): void {
  if (!/^[0-9a-f-]{36}$/.test(runId)) throw new Error("bad input");
  const set =
    change === "rewritten"
      ? "calendar_version = calendar_version + 1"
      : "result = jsonb_set(result, '{data,data,calendar}', (select jsonb_agg(e - 'channel_key') from jsonb_array_elements(result #> '{data,data,calendar}') e))";
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", `update public.runs set ${set} where id = '${runId}'`], { encoding: "utf8" });
}

// Test only: the dates of the posts on the board that came from a run's calendar, in its order.
export function calendarPostDatesForTest(runId: string): string[] {
  if (!/^[0-9a-f-]{36}$/.test(runId)) throw new Error("bad input");
  const sql = `select scheduled_on from public.posts where source_run_id = '${runId}' order by source_calendar_version, source_position`;
  return execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-Atc", sql], { encoding: "utf8" })
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

// Test only: makes a file on a post count as this many bytes of the agency's storage, on the LOCAL stack.
export function sizeWorkFileForTest(fileId: string, bytes: number): void {
  if (!/^[0-9a-f-]{36}$/.test(fileId) || !Number.isSafeInteger(bytes) || bytes < 1) throw new Error("bad input");
  const sql = `update public.work_files set size_bytes = ${bytes} where id = '${fileId}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: deletes the stored object behind a file of a post on the LOCAL stack, leaving its row.
export function loseWorkObjectForTest(postId: string, name: string): void {
  if (!/^[0-9a-f-]{36}$/.test(postId) || !/^[a-z0-9._-]+$/.test(name)) throw new Error("bad input");
  const sql =
    "set storage.allow_delete_query = 'true'; delete from storage.objects where bucket_id = 'work-files' and name = " +
    `(select storage_path from public.work_files where post_id = '${postId}' and name = '${name}')`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: moves a link's last day into the past on the LOCAL stack, as if the 14 days were over
// and the worker's clean-up had not come by yet.
export function expireApprovalLinkForTest(linkId: string): void {
  if (!/^[0-9a-f-]{36}$/.test(linkId)) throw new Error("bad input");
  const sql = `update public.approval_links set expires_at = now() - interval '1 minute' where id = '${linkId}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// Test only: the id of the approval link behind an address the team was shown, to hand to the worker's
// job (runLocalJob "previews"). Read on the LOCAL stack as the database owner: no screen shows it.
export function approvalLinkIdForTest(token: string): string {
  if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("bad input");
  const sql = `select id from public.approval_links where token = '${token}'`;
  return execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-tA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim();
}

// Test only: runs the queued answers of a project's website reading on the LOCAL stack, once the
// reading is stored.
export async function answerFromWebsiteForTest(projectId: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/.test(projectId)) throw new Error("bad input");
  const sql = `select id from public.digests where client_id = '${projectId}' and snapshot_id is not null and status = 'pending'`;
  let id = "";
  await expect
    .poll(() => (id = execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-tA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim()), { timeout: 30_000 })
    .toMatch(/^[0-9a-f-]{36}$/);
  return runLocalJob("digest", id);
}

// Test only: where each saved fact of a project says it came from.
export function factSourcesForTest(projectId: string): Record<string, string> {
  if (!/^[0-9a-f-]{36}$/.test(projectId)) throw new Error("bad input");
  const sql = `select field, source from public.client_facts where client_id = '${projectId}'`;
  const out = execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-tA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
  return Object.fromEntries(out.trim().split(/\r?\n/).map((l) => l.split("|") as [string, string]));
}

// Test only: the connected system of a project, as the database owner (the browser is not told ids of
// other people's rows, and the page does not show them).
export function systemIdForTest(projectId: string, provider: "hubspot" | "odoo" = "hubspot"): string {
  if (!/^[0-9a-f-]{36}$/.test(projectId)) throw new Error("bad id");
  const sql = `select id from public.client_systems where client_id = '${projectId}' and provider = '${provider}'`;
  return execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-tA", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" }).trim();
}

// Does something that saves, and waits for that save's own whole answer, so that a reload cannot cut it off.
// Every page also asks for the running work every few seconds, from the same address, so the answer is
// known by what was sent: the id of the post or run whose page this is.
export async function untilSaved(page: Page, act: () => Promise<unknown>): Promise<void> {
  const id = page.url().match(/[0-9a-f]{8}-[0-9a-f-]{27}/g)!.at(-1)!;
  const answered = page.waitForResponse((r) => r.request().method() === "POST" && !!r.request().postData()?.includes(id));
  await act();
  await (await answered).finished();
}

// Test only: gives a project a run waiting for an answer on the LOCAL stack, or cancels it. No worker takes a waiting run.
export function waitingRunForTest(projectId: string, change: "add" | "cancel"): void {
  if (!/^[0-9a-f-]{36}$/.test(projectId)) throw new Error("bad input");
  const sql =
    change === "add"
      ? `insert into public.runs (agency_id, client_id, type_key, language, cost_ceiling_usd, status) select agency_id, id, 'custom', 'en', 1, 'waiting_for_input' from public.clients where id = '${projectId}'`
      : `update public.runs set status = 'cancelled' where client_id = '${projectId}'`;
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}
