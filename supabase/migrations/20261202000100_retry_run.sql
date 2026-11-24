-- Retry a failed run from where it stopped. Steps that finished stay finished (and are never billed
-- again); only the steps that failed or came back incomplete get a fresh set of 3 attempts, and the
-- run goes back in the queue. This is "retry failed step", distinct from starting a new run.

-- The status guard still refuses to change any finished run, except for this one move: failed to
-- queued, made by retry_run (which sets a transaction-local marker no API caller can set).
create or replace function private.runs_status_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if private.run_is_finished(old.status)
       and not (old.status = 'failed' and new.status = 'queued' and coalesce(current_setting('growpin.retrying', true), '') = 'on') then
      raise exception 'GP:invalid_input';
    end if;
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

create function public.retry_run(_run uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _e record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.status, r.counts_toward_usage into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _r.status <> 'failed' then raise exception 'GP:invalid_input'; end if;
  -- A run that was refunded (it failed before any specialist finished) counts again, if the plan allows.
  if not _r.counts_toward_usage then
    select * into _e from private.agency_entitlements(_r.agency_id);
    if _e.runs_used >= _e.runs_limit then raise exception 'GP:limit_runs'; end if;
    update private.run_usage set counts = true where run_id = _run;
  end if;
  update public.run_steps
     set status = 'queued', attempt = 0, error_code = null, finished_at = null
   where run_id = _run and status in ('failed', 'incomplete', 'blocked', 'cancelled', 'running');
  perform set_config('growpin.retrying', 'on', true);
  update public.runs
     set status = 'queued', error_code = null, finished_at = null, result = null, qa_verdict = null,
         counts_toward_usage = true, not_before = null, lease_until = null, lease_token = null
   where id = _run;
  perform set_config('growpin.retrying', 'off', true);
  perform private.log_audit(_r.agency_id, 'run.retried', 'run', _run::text, '{}'::jsonb);
end $$;

revoke execute on function public.retry_run(uuid) from public, anon;
grant execute on function public.retry_run(uuid) to authenticated;
