-- Runs and digests as a leased job queue for the worker process on the VPS. Trigger.dev and its
-- wait tokens are removed: user actions only change rows, and the worker polls for work.

alter table public.runs
  add column lease_until timestamptz,
  add column lease_token uuid,
  add column not_before timestamptz,
  add column pauses int not null default 0,
  add column crashes int not null default 0;
create index runs_queue_idx on public.runs (status, not_before);

alter table public.digests
  add column lease_until timestamptz,
  add column lease_token uuid,
  add column attempts int not null default 0;

-- Wait tokens are gone.
drop function public.worker_set_wait(uuid, text);
drop table private.run_waits;

-- Status guard: as before, plus a status change resets the queue counters.
create or replace function private.runs_status_guard() returns trigger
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
    new.pauses := 0;
    new.crashes := 0;
  end if;
  new.updated_at := now();
  return new;
end $$;

-- cancel_run and answer_run no longer hand back a token.
drop function public.cancel_run(uuid);
drop function public.answer_run(uuid, jsonb);

create function public.cancel_run(_run uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.status into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _r.status not in ('queued', 'running', 'waiting_for_input') then raise exception 'GP:invalid_input'; end if;
  update public.run_steps set status = 'cancelled', finished_at = now()
   where run_id = _run and status in ('queued', 'running');
  update public.runs set status = 'cancelled', finished_at = now() where id = _run;
  perform private.log_audit(_r.agency_id, 'run.cancelled', 'run', _run::text, '{}'::jsonb);
end $$;

create function public.answer_run(_run uuid, _answers jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _asked int := 0;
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
  -- Back to running: the worker picks it up on its next poll (a waiting run holds no lease).
  update public.runs set answers = _answers, status = 'running', not_before = null where id = _run;
  perform private.log_audit(_r.agency_id, 'run.answered', 'run', _run::text, '{}'::jsonb);
end $$;

revoke execute on function public.cancel_run(uuid), public.answer_run(uuid, jsonb) from public, anon;
grant execute on function public.cancel_run(uuid), public.answer_run(uuid, jsonb) to authenticated;

-- A new request starts the digest over: fresh attempts, no lease.
create or replace function public.request_digest(_kind text, _id uuid) returns uuid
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
      set status = 'pending', facts = null, error_code = null, attempts = 0, lease_until = null, lease_token = null, updated_at = now()
    returning id into _digest;
  else
    insert into public.digests (agency_id, client_id, data_file_id) values (_agency, _client, _id)
    on conflict (data_file_id) do update
      set status = 'pending', facts = null, error_code = null, attempts = 0, lease_until = null, lease_token = null, updated_at = now()
    returning id into _digest;
  end if;
  return _digest;
end $$;

-- Queue RPCs (service role only) ------------------------------------------------------
-- Every claim hands out a lease token. Renewing and releasing need that token, so a pass that
-- lost its lease (it expired and the run was claimed again) can never extend or clear the new
-- holder's lease. Claims are serialised by one transaction-level advisory lock, so the
-- per-agency limit (at most 2 leased runs) holds even with concurrent claimers.
create function public.worker_claim_run(_lease_seconds int) returns table (run_id uuid, lease_token uuid)
language plpgsql security definer set search_path = '' as $$
declare _id uuid; _token uuid := gen_random_uuid();
begin
  perform pg_advisory_xact_lock(727001);
  select r.id into _id from public.runs r
   where r.status in ('queued', 'running')
     and (r.lease_until is null or r.lease_until < now())
     and (r.not_before is null or r.not_before <= now())
     and (select count(*) from public.runs o where o.agency_id = r.agency_id and o.lease_until > now()) < 2
   order by r.created_at, r.id
   limit 1
   for update skip locked;
  if _id is null then return; end if;
  update public.runs
     set lease_until = now() + make_interval(secs => greatest(coalesce(_lease_seconds, 120), 10)), lease_token = _token
   where id = _id;
  return query select _id, _token;
end $$;

-- Extends a lease only for its holder, and only while it is still held. False means the lease
-- is lost: the caller must stop working on the run.
create function public.worker_renew_run(_run uuid, _token uuid, _lease_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.runs set lease_until = now() + make_interval(secs => greatest(coalesce(_lease_seconds, 120), 10))
   where id = _run and lease_token = _token and lease_until > now();
  return found;
end $$;

-- Gives a run back (only its holder can). A delay (retry later) makes it unclaimable until then
-- and counts a pause; a crashed pass counts a crash. 40 pauses or 3 crashes fail the run; the
-- code is returned. A release with a stale token changes nothing and returns null.
create function public.worker_release_run(_run uuid, _token uuid, _delay_seconds int, _crashed boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare _r record; _delay int := greatest(coalesce(_delay_seconds, 0), 0); _crash boolean := coalesce(_crashed, false);
  _code text;
begin
  update public.runs r
     set lease_until = null,
         lease_token = null,
         not_before = case when _delay > 0 then now() + make_interval(secs => _delay) else null end,
         pauses = r.pauses + case when _delay > 0 and not _crash then 1 else 0 end,
         crashes = r.crashes + case when _crash then 1 else 0 end
   where r.id = _run and r.lease_token is not distinct from _token
  returning r.status, r.pauses, r.crashes into _r;
  if not found then return null; end if;
  if private.run_is_finished(_r.status) then return null; end if;
  if _r.crashes >= 3 then
    _code := 'worker_error';
  elsif _r.pauses >= 40 then
    _code := 'stalled';
  end if;
  if _code is not null then
    update public.runs set status = 'failed', error_code = _code, finished_at = now() where id = _run;
  end if;
  return _code;
end $$;

create function public.worker_housekeeping() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _runs int; _digests int;
begin
  with x as (
    update public.runs set status = 'cancelled', error_code = 'no_answer', finished_at = now(),
           lease_until = null, lease_token = null
     where status = 'waiting_for_input' and updated_at < now() - interval '7 days'
    returning 1)
  select count(*) into _runs from x;
  with y as (
    update public.digests set status = 'failed', error_code = 'worker_error', lease_until = null, lease_token = null,
           updated_at = now()
     where status = 'pending' and attempts >= 3 and (lease_until is null or lease_until < now())
    returning 1)
  select count(*) into _digests from y;
  return jsonb_build_object('expired_runs', _runs, 'failed_digests', _digests);
end $$;

create function public.worker_claim_digest(_lease_seconds int)
returns table (digest_id uuid, attempt int, lease_token uuid)
language plpgsql security definer set search_path = '' as $$
declare _id uuid; _a int; _token uuid := gen_random_uuid();
begin
  perform pg_advisory_xact_lock(727001);
  select d.id into _id from public.digests d
   where d.status = 'pending' and d.attempts < 3 and (d.lease_until is null or d.lease_until < now())
   order by d.updated_at, d.id
   limit 1
   for update skip locked;
  if _id is null then return; end if;
  update public.digests d
     set lease_until = now() + make_interval(secs => greatest(coalesce(_lease_seconds, 120), 10)),
         lease_token = _token, attempts = d.attempts + 1
   where d.id = _id
  returning d.attempts into _a;
  return query select _id, _a, _token;
end $$;

create function public.worker_renew_digest(_digest uuid, _token uuid, _lease_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.digests set lease_until = now() + make_interval(secs => greatest(coalesce(_lease_seconds, 120), 10))
   where id = _digest and lease_token = _token and lease_until > now();
  return found;
end $$;

-- Gives a digest back (only its holder can); a delay keeps it unclaimable for that long (backoff).
create function public.worker_release_digest(_digest uuid, _token uuid, _delay_seconds int) returns void
language plpgsql security definer set search_path = '' as $$
declare _delay int := greatest(coalesce(_delay_seconds, 0), 0);
begin
  update public.digests
     set lease_until = case when _delay > 0 then now() + make_interval(secs => _delay) else null end,
         lease_token = null
   where id = _digest and lease_token is not distinct from _token;
end $$;

revoke execute on function
  public.worker_claim_run(int),
  public.worker_renew_run(uuid, uuid, int),
  public.worker_release_run(uuid, uuid, int, boolean),
  public.worker_housekeeping(),
  public.worker_claim_digest(int),
  public.worker_renew_digest(uuid, uuid, int),
  public.worker_release_digest(uuid, uuid, int)
from public, anon, authenticated;
grant execute on function
  public.worker_claim_run(int),
  public.worker_renew_run(uuid, uuid, int),
  public.worker_release_run(uuid, uuid, int, boolean),
  public.worker_housekeeping(),
  public.worker_claim_digest(int),
  public.worker_renew_digest(uuid, uuid, int),
  public.worker_release_digest(uuid, uuid, int)
to service_role;
