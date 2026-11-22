-- M3b: deliverable runs, their steps, AI digests and the worker's RPCs.
-- Agency users read through RLS and act through user RPCs. The background worker uses the
-- service role, which holds select grants and the worker_* RPCs only (no direct table writes).

create type public.run_status as enum (
  'draft', 'queued', 'running', 'waiting_for_input', 'needs_revision', 'blocked', 'failed', 'cancelled', 'completed'
);
create type public.step_status as enum (
  'queued', 'running', 'completed', 'failed', 'incomplete', 'skipped', 'blocked', 'cancelled'
);
create type public.qa_verdict as enum ('pass', 'needs_revision', 'blocked');

-- Keep in step with DEFAULT_RUN_COST_CEILING_USD and RETRYABLE in src/worker/core/limits.ts.
create function private.default_run_cost_ceiling_usd() returns numeric
language sql immutable set search_path = '' as $$ select 2::numeric $$;
create function private.retryable_errors() returns text[]
language sql immutable set search_path = '' as $$
  select array['rate_limited', 'upstream', 'network', 'timeout', 'truncated', 'invalid_output', 'invalid_plan']
$$;
create function private.run_is_finished(_s public.run_status) returns boolean
language sql immutable set search_path = '' as $$
  select _s in ('needs_revision', 'blocked', 'failed', 'cancelled', 'completed')
$$;

-- Tables ----------------------------------------------------------------------
create table public.deliverable_types (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  name_en text not null,
  name_ar text not null,
  core_agents text[] not null default '{}',
  expected_parts text[] not null default '{}',
  layout_key text not null,
  active boolean not null default true,
  sort_order int not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.deliverable_types (key, name_en, name_ar, core_agents, expected_parts, layout_key, sort_order) values
  ('lead_gen_90', '90-day lead generation plan', 'خطة توليد العملاء المحتملين لمدة 90 يومًا',
    '{strategy,paid_media,crm_automation,commercial}', '{metrics,charts,roadmap}', 'plan', 1),
  ('go_to_market', 'Go-to-market strategy', 'استراتيجية دخول السوق',
    '{strategy,commercial}', '{metrics,charts,roadmap}', 'plan', 2),
  ('paid_ads', 'Paid advertising plan', 'خطة الإعلانات المدفوعة',
    '{paid_media,creative}', '{metrics,charts,roadmap}', 'plan', 3),
  ('content_calendar', 'Content calendar', 'تقويم المحتوى',
    '{content_social,creative}', '{metrics,charts,calendar}', 'calendar', 4),
  ('custom', 'Custom deliverable', 'مخرج مخصص',
    '{}', '{metrics,charts,roadmap}', 'plan', 5);

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  type_key text not null references public.deliverable_types,
  language text not null check (language in ('en', 'ar')),
  brief text not null default '' check (char_length(brief) <= 8000),
  requested_agents text[] not null default '{}',
  status public.run_status not null default 'queued',
  context_snapshot jsonb,
  plan jsonb,
  questions jsonb,
  answers jsonb,
  result jsonb,
  qa_verdict public.qa_verdict,
  revision_count int not null default 0 check (revision_count between 0 and 1),
  cost_ceiling_usd numeric(10, 4) not null check (cost_ceiling_usd > 0),
  error_code text check (error_code ~ '^[a-z_]{1,32}$'),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz not null default now()
);
create index runs_client_idx on public.runs (client_id, created_at desc);

create table public.run_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs on delete cascade,
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  step_key text not null check (step_key ~ '^[a-z][a-z0-9_:]{0,63}$'),
  agent_key text,
  prompt_version int,
  model text,
  status public.step_status not null default 'queued',
  attempt int not null default 0 check (attempt between 0 and 3),
  depends_on text[] not null default '{}',
  task text check (task is null or char_length(task) <= 8000),
  narrative text,
  data jsonb,
  error_code text check (error_code ~ '^[a-z_]{1,32}$'),
  skip_reason text,
  tokens_in int not null default 0,
  tokens_out int not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  started_at timestamptz,
  finished_at timestamptz,
  unique (run_id, step_key),
  check (status <> 'skipped' or skip_reason is not null)
);

alter table public.ai_calls
  add column run_id uuid references public.runs on delete set null,
  add column step_id uuid references public.run_steps on delete set null;
create index ai_calls_run_idx on public.ai_calls (run_id) where run_id is not null;

create table public.digests (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  document_id uuid unique references public.client_documents on delete cascade,
  data_file_id uuid unique references public.client_data_files on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'ok', 'failed')),
  facts jsonb,
  language text check (language in ('en', 'ar')),
  model text,
  error_code text check (error_code ~ '^[a-z_]{1,32}$'),
  updated_at timestamptz not null default now(),
  check ((document_id is null) <> (data_file_id is null))
);

create table private.run_waits (
  run_id uuid primary key references public.runs on delete cascade,
  token_id text not null check (char_length(token_id) between 1 and 200),
  created_at timestamptz not null default now()
);
revoke all on private.run_waits from public, anon, authenticated;

alter table public.deliverable_types enable row level security;
alter table public.runs enable row level security;
alter table public.run_steps enable row level security;
alter table public.digests enable row level security;
create policy deliverable_types_select on public.deliverable_types for select to authenticated using (true);
create policy runs_select on public.runs for select to authenticated using (public.can_access_client(client_id));
create policy run_steps_select on public.run_steps for select to authenticated using (public.can_access_client(client_id));
create policy digests_select on public.digests for select to authenticated using (public.can_access_client(client_id));
grant select on public.deliverable_types, public.runs, public.run_steps, public.digests to authenticated;

-- Status guard ------------------------------------------------------------------
-- A finished run never changes status again. Completed requires a QA pass and every step
-- completed (or skipped with a reason), so an honest refusal can never become a Pass.
create function private.runs_status_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if private.run_is_finished(old.status) then raise exception 'GP:invalid_input'; end if;
    if new.status = 'completed' then
      if new.qa_verdict is distinct from 'pass' then raise exception 'GP:invalid_input'; end if;
      if not exists (select 1 from public.run_steps s where s.run_id = new.id and s.agent_key = 'qa_reviewer' and s.status = 'completed')
         or exists (select 1 from public.run_steps s where s.run_id = new.id
                    and not (s.status = 'completed' or (s.status = 'skipped' and s.skip_reason is not null))) then
        raise exception 'GP:invalid_input';
      end if;
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger runs_status_guard before update on public.runs
  for each row execute function private.runs_status_guard();

-- User RPCs ---------------------------------------------------------------------
create function public.start_run(_client uuid, _type text, _language text, _brief text, _requested text[])
returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _id uuid; _req text[] := coalesce(_requested, '{}');
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if not exists (select 1 from public.deliverable_types t where t.key = _type and t.active)
     or _language is null or _language not in ('en', 'ar')
     or char_length(coalesce(_brief, '')) > 8000
     or cardinality(_req) > 10
     or exists (select 1 from unnest(_req) r
                where not exists (select 1 from public.agents a where a.key = r and a.kind = 'specialist' and a.active)) then
    raise exception 'GP:invalid_input';
  end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  insert into public.runs (agency_id, client_id, type_key, language, brief, requested_agents, cost_ceiling_usd, created_by)
  values (_agency, _client, _type, _language, coalesce(_brief, ''),
    array(select distinct r from unnest(_req) r order by r), private.default_run_cost_ceiling_usd(), auth.uid())
  returning id into _id;
  perform private.log_audit(_agency, 'run.started', 'run', _id::text,
    jsonb_build_object('client_id', _client, 'type', _type, 'language', _language));
  return _id;
end $$;

-- Returns the pending wait token (if any) so the caller can wake the worker.
create function public.cancel_run(_run uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare _r record; _token text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.status into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _r.status not in ('queued', 'running', 'waiting_for_input') then raise exception 'GP:invalid_input'; end if;
  update public.run_steps set status = 'cancelled', finished_at = now()
   where run_id = _run and status in ('queued', 'running');
  update public.runs set status = 'cancelled', finished_at = now() where id = _run;
  delete from private.run_waits where run_id = _run returning token_id into _token;
  perform private.log_audit(_r.agency_id, 'run.cancelled', 'run', _run::text, '{}'::jsonb);
  return _token;
end $$;

create function public.answer_run(_run uuid, _answers jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare _r record; _token text; _asked int := 0;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.status, r.questions into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if jsonb_typeof(_r.questions) = 'array' then _asked := jsonb_array_length(_r.questions); end if;
  if _r.status <> 'waiting_for_input'
     or _answers is null or jsonb_typeof(_answers) <> 'array'
     or jsonb_array_length(_answers) <> _asked
     or exists (select 1 from jsonb_array_elements(_answers) e
                where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') > 2000) then
    raise exception 'GP:invalid_input';
  end if;
  update public.runs set answers = _answers, status = 'running' where id = _run;
  delete from private.run_waits where run_id = _run returning token_id into _token;
  perform private.log_audit(_r.agency_id, 'run.answered', 'run', _run::text, '{}'::jsonb);
  return _token;
end $$;

create function public.request_digest(_kind text, _id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _client uuid; _parse text; _digest uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _kind = 'document' then
    select d.agency_id, d.client_id, d.parse_status into _agency, _client, _parse from public.client_documents d where d.id = _id;
  elsif _kind = 'data_file' then
    select f.agency_id, f.client_id, f.parse_status into _agency, _client, _parse from public.client_data_files f where f.id = _id;
  else
    raise exception 'GP:invalid_input';
  end if;
  if _client is null then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _parse <> 'parsed' then raise exception 'GP:invalid_input'; end if;
  if _kind = 'document' then
    insert into public.digests (agency_id, client_id, document_id) values (_agency, _client, _id)
    on conflict (document_id) do update
      set status = 'pending', facts = null, error_code = null, updated_at = now()
    returning id into _digest;
  else
    insert into public.digests (agency_id, client_id, data_file_id) values (_agency, _client, _id)
    on conflict (data_file_id) do update
      set status = 'pending', facts = null, error_code = null, updated_at = now()
    returning id into _digest;
  end if;
  return _digest;
end $$;

create function public.admin_update_deliverable_type(_key text, _core_agents text[], _active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  if _core_agents is null or _active is null
     or cardinality(_core_agents) <> (select count(distinct r) from unnest(_core_agents) r)
     or exists (select 1 from unnest(_core_agents) r
                where not exists (select 1 from public.agents a where a.key = r and a.kind = 'specialist')) then
    raise exception 'GP:invalid_input';
  end if;
  update public.deliverable_types
     set core_agents = _core_agents, active = _active, updated_at = now()
   where key = _key;
  if not found then raise exception 'GP:not_found'; end if;
  perform private.log_audit(null, 'deliverable_type.updated', 'deliverable_type', _key,
    jsonb_build_object('core_agents', _core_agents, 'active', _active));
end $$;

revoke execute on function
  public.start_run(uuid, text, text, text, text[]),
  public.cancel_run(uuid),
  public.answer_run(uuid, jsonb),
  public.request_digest(text, uuid),
  public.admin_update_deliverable_type(text, text[], boolean)
from public, anon;
grant execute on function
  public.start_run(uuid, text, text, text, text[]),
  public.cancel_run(uuid),
  public.answer_run(uuid, jsonb),
  public.request_digest(text, uuid),
  public.admin_update_deliverable_type(text, text[], boolean)
to authenticated;

-- Worker RPCs (service role only) -----------------------------------------------
-- Claim a step for one attempt. `claimed` is true only when this call started a new attempt;
-- the caller then owns it. A completed step comes back unchanged, so its output is reused and
-- never billed again. A step left running by a worker that died (no finish for 10 minutes) is
-- taken over as a new attempt, or failed with `timeout` once its 3 attempts are used.
create function public.worker_claim_step(_run uuid, _step_key text, _agent text, _depends text[], _task text)
returns table (step_id uuid, status public.step_status, attempt int, claimed boolean)
language plpgsql security definer set search_path = '' as $$
declare _r record; _s record; _claimed boolean := false;
begin
  select r.agency_id, r.client_id, r.status into _r from public.runs r where r.id = _run;
  if not found then raise exception 'GP:not_found'; end if;
  if _r.status not in ('queued', 'running') then raise exception 'GP:invalid_input'; end if;
  insert into public.run_steps (run_id, agency_id, client_id, step_key, agent_key, depends_on, task)
  values (_run, _r.agency_id, _r.client_id, _step_key, _agent, coalesce(_depends, '{}'), _task)
  on conflict (run_id, step_key) do nothing;
  select s.id, s.status, s.attempt, s.error_code, s.started_at into _s
    from public.run_steps s where s.run_id = _run and s.step_key = _step_key for update;
  if _s.status = 'running' and _s.started_at < now() - interval '10 minutes' then
    if _s.attempt >= 3 then
      update public.run_steps s set status = 'failed', error_code = 'timeout', finished_at = now()
       where s.id = _s.id
      returning s.status into _s.status;
    else
      _s.status := 'queued';
    end if;
  end if;
  if _s.attempt < 3 and (_s.status in ('queued', 'incomplete')
       or (_s.status = 'failed' and _s.error_code = any (private.retryable_errors()))) then
    update public.run_steps s
       set status = 'running', attempt = s.attempt + 1, error_code = null, started_at = now(), finished_at = null,
           agent_key = coalesce(_agent, s.agent_key), task = coalesce(_task, s.task),
           depends_on = coalesce(_depends, s.depends_on)
     where s.id = _s.id
    returning s.status, s.attempt into _s.status, _s.attempt;
    _claimed := true;
  end if;
  return query select _s.id, _s.status, _s.attempt, _claimed;
exception when check_violation then
  raise exception 'GP:invalid_input';
end $$;

-- Finish one attempt: the step's output and its ai_call are written in one transaction.
-- A finish that arrives after the step stopped running (cancelled, or reclaimed after a stall)
-- changes nothing but the step's cost, and its ai_call is still recorded.
create function public.worker_finish_step(
  _step uuid, _status public.step_status, _narrative text, _data jsonb, _error text,
  _agent text, _version int, _model text, _tokens_in int, _tokens_out int, _cost numeric,
  _latency int, _outcome text
) returns void
language plpgsql security definer set search_path = '' as $$
declare _s record; _ti int := greatest(coalesce(_tokens_in, 0), 0); _to int := greatest(coalesce(_tokens_out, 0), 0);
  _c numeric := greatest(coalesce(_cost, 0), 0);
begin
  if _status is null or _status not in ('completed', 'failed', 'incomplete')
     or (_status <> 'completed' and _error is null) then
    raise exception 'GP:invalid_input';
  end if;
  select s.id, s.run_id, s.agency_id, s.client_id, s.status into _s from public.run_steps s where s.id = _step for update;
  if not found then raise exception 'GP:not_found'; end if;
  if _s.status <> 'running' then
    -- Cancelled meanwhile, or taken over after a stall: the step keeps its state, but the call
    -- was made and paid for, so its cost is still recorded.
    update public.run_steps s set tokens_in = s.tokens_in + _ti, tokens_out = s.tokens_out + _to, cost_usd = s.cost_usd + _c
     where s.id = _step;
  else
    update public.run_steps s
       set status = _status,
           narrative = case when _status = 'completed' then _narrative else s.narrative end,
           data = case when _status = 'completed' then _data else coalesce(_data, s.data) end,
           error_code = case when _status = 'completed' then null else _error end,
           agent_key = coalesce(_agent, s.agent_key), prompt_version = coalesce(_version, s.prompt_version),
           model = coalesce(_model, s.model),
           tokens_in = s.tokens_in + _ti, tokens_out = s.tokens_out + _to, cost_usd = s.cost_usd + _c,
           finished_at = now()
     where s.id = _step;
  end if;
  if _model is not null then
    insert into public.ai_calls (purpose, agency_id, client_id, run_id, step_id, agent_key, prompt_version, model,
      tokens_in, tokens_out, cost_usd, latency_ms, outcome)
    values ('run_step', _s.agency_id, _s.client_id, _s.run_id, _step, _agent, _version, _model,
      _ti, _to, _cost, greatest(coalesce(_latency, 0), 0), _outcome);
  end if;
exception when check_violation or not_null_violation then
  raise exception 'GP:invalid_input';
end $$;

-- Only whitelisted columns change; anything else in the patch is ignored.
create function public.worker_update_run(_run uuid, _patch jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if _patch is null or jsonb_typeof(_patch) <> 'object' then raise exception 'GP:invalid_input'; end if;
  update public.runs r set
    status = case when _patch ? 'status' then (_patch ->> 'status')::public.run_status else r.status end,
    context_snapshot = case when _patch ? 'context_snapshot' then _patch -> 'context_snapshot' else r.context_snapshot end,
    plan = case when _patch ? 'plan' then _patch -> 'plan' else r.plan end,
    questions = case when _patch ? 'questions' then _patch -> 'questions' else r.questions end,
    result = case when _patch ? 'result' then _patch -> 'result' else r.result end,
    qa_verdict = case when _patch ? 'qa_verdict' then (_patch ->> 'qa_verdict')::public.qa_verdict else r.qa_verdict end,
    revision_count = case when _patch ? 'revision_count' then (_patch ->> 'revision_count')::int else r.revision_count end,
    error_code = case when _patch ? 'error_code' then _patch ->> 'error_code' else r.error_code end,
    started_at = case when _patch ? 'started_at' then (_patch ->> 'started_at')::timestamptz else r.started_at end,
    finished_at = case when _patch ? 'finished_at' then (_patch ->> 'finished_at')::timestamptz else r.finished_at end
  where r.id = _run;
  if not found then raise exception 'GP:not_found'; end if;
exception when check_violation or not_null_violation or invalid_text_representation or invalid_datetime_format
  or datetime_field_overflow or numeric_value_out_of_range then
  raise exception 'GP:invalid_input';
end $$;

create function public.worker_set_wait(_run uuid, _token text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.runs r where r.id = _run and r.status = 'waiting_for_input') then
    raise exception 'GP:invalid_input';
  end if;
  insert into private.run_waits (run_id, token_id) values (_run, _token)
  on conflict (run_id) do update set token_id = excluded.token_id, created_at = now();
exception when check_violation or not_null_violation then
  raise exception 'GP:invalid_input';
end $$;

create function public.worker_record_digest(
  _digest uuid, _status text, _facts jsonb, _language text, _model text, _error text,
  _tokens_in int, _tokens_out int, _cost numeric, _latency int
) returns void
language plpgsql security definer set search_path = '' as $$
declare _d record;
begin
  update public.digests d
     set status = _status, facts = case when _status = 'ok' then _facts else null end,
         language = _language, model = _model, error_code = case when _status = 'ok' then null else _error end,
         updated_at = now()
   where d.id = _digest
  returning d.agency_id, d.client_id into _d;
  if not found then raise exception 'GP:not_found'; end if;
  if _model is not null then
    insert into public.ai_calls (purpose, agency_id, client_id, agent_key, prompt_version, model,
      tokens_in, tokens_out, cost_usd, latency_ms, outcome)
    values ('digest', _d.agency_id, _d.client_id, 'digest',
      (select a.active_version from public.agents a where a.key = 'digest'), _model,
      greatest(coalesce(_tokens_in, 0), 0), greatest(coalesce(_tokens_out, 0), 0), _cost,
      greatest(coalesce(_latency, 0), 0), case when _status = 'ok' then 'ok' else coalesce(_error, 'failed') end);
  end if;
exception when check_violation or not_null_violation then
  raise exception 'GP:invalid_input';
end $$;

revoke execute on function
  public.worker_claim_step(uuid, text, text, text[], text),
  public.worker_finish_step(uuid, public.step_status, text, jsonb, text, text, int, text, int, int, numeric, int, text),
  public.worker_update_run(uuid, jsonb),
  public.worker_set_wait(uuid, text),
  public.worker_record_digest(uuid, text, jsonb, text, text, text, int, int, numeric, int)
from public, anon, authenticated;
grant execute on function
  public.worker_claim_step(uuid, text, text, text[], text),
  public.worker_finish_step(uuid, public.step_status, text, jsonb, text, text, int, text, int, int, numeric, int, text),
  public.worker_update_run(uuid, jsonb),
  public.worker_set_wait(uuid, text),
  public.worker_record_digest(uuid, text, jsonb, text, text, text, int, int, numeric, int)
to service_role;

-- The worker reads what it needs and nothing else; it never writes tables directly.
grant select on
  public.clients, public.client_facts, public.client_documents, public.client_data_files, public.website_snapshots,
  public.agents, public.prompt_versions, public.deliverable_types, public.runs, public.run_steps, public.digests,
  public.ai_calls
to service_role;
