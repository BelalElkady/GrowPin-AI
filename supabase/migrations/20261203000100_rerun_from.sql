-- Re-run a finished run from a chosen step. The step and everything that depends on it run again;
-- the steps before it keep their results and are not billed again. Works for runs that failed, were
-- cancelled, completed, need revision or were blocked. (retry_run stays the one-click "continue
-- failed steps".)

-- A finished run may go back to the queue, but only through the two functions that set the marker.
create or replace function private.runs_status_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if private.run_is_finished(old.status)
       and not (new.status = 'queued' and coalesce(current_setting('growpin.retrying', true), '') = 'on') then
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

create function public.rerun_run_from(_run uuid, _step_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _agent text; _e record; _agents text[]; _grew boolean; _redo text[] := '{}'; _need text[] := '{}';
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.status, r.counts_toward_usage, r.plan into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if not private.run_is_finished(_r.status) then raise exception 'GP:invalid_input'; end if;
  if _step_key is null or _step_key !~ '^(plan|spec:[a-z0-9_]+|consolidate|qa|consolidate_r1|qa_r1)$' then raise exception 'GP:invalid_input'; end if;
  -- A box that never started (a cancelled run) is a fine place to start from; a specialist must be in the plan.
  _agent := case when _step_key like 'spec:%' then substr(_step_key, 6) end;
  if _agent is not null
     and not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key = _step_key)
     and not exists (select 1 from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p where p ->> 'agent' = _agent) then
    raise exception 'GP:invalid_input';
  end if;

  -- Every step before the chosen one must have finished successfully: the plan, the specialists it
  -- waits for (or, for consolidation and QA, all of them), and the earlier consolidation or QA.
  if _step_key <> 'plan' then
    _need := array['plan'];
    if _step_key like 'spec:%' then
      _agents := array[_agent];
      loop
        select coalesce(array_agg(distinct a), '{}') into _agents from (
          select unnest(_agents) as a
          union
          select jsonb_array_elements_text(p -> 'depends_on')
            from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p
           where p ->> 'agent' = any (_agents)
        ) x;
        select exists (select 1 from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p,
                              jsonb_array_elements_text(p -> 'depends_on') d
                        where p ->> 'agent' = any (_agents) and not (d = any (_agents))) into _grew;
        exit when not _grew;
      end loop;
      _need := _need || array(select 'spec:' || a from unnest(_agents) a where a <> _agent);
    else
      _need := _need || array(select 'spec:' || (p ->> 'agent') from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p);
      if _step_key in ('qa', 'consolidate_r1', 'qa_r1') then _need := _need || array['consolidate']; end if;
      if _step_key in ('consolidate_r1', 'qa_r1') then _need := _need || array['qa']; end if;
      if _step_key = 'qa_r1' then _need := _need || array['consolidate_r1']; end if;
    end if;
    if exists (select 1 from unnest(_need) k
                where not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key = k and s.status = 'completed')) then
      raise exception 'GP:previous_step_incomplete';
    end if;
  end if;

  -- A run that was refunded counts again, within the plan.
  if not _r.counts_toward_usage then
    select * into _e from private.agency_entitlements(_r.agency_id);
    if _e.runs_used >= _e.runs_limit then raise exception 'GP:limit_runs'; end if;
    update private.run_usage set counts = true where run_id = _run;
  end if;

  -- Which steps run again.
  if _step_key = 'plan' then
    -- A new plan may use other agents: every step goes, except the plan itself, which restarts.
    _redo := array['plan'];
    delete from public.run_steps where run_id = _run and step_key <> 'plan';
  elsif _step_key like 'spec:%' then
    _agents := array[_agent];
    loop
      select coalesce(array_agg(distinct x.agent_key), '{}') into _agents from (
        select unnest(_agents) as agent_key
        union
        select s.agent_key from public.run_steps s where s.run_id = _run and s.step_key like 'spec:%' and s.depends_on && _agents
      ) x;
      select exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key like 'spec:%'
                      and s.depends_on && _agents and not (s.agent_key = any (_agents))) into _grew;
      exit when not _grew;
    end loop;
    select coalesce(array_agg(s.step_key), '{}') into _redo from public.run_steps s
     where s.run_id = _run and ((s.step_key like 'spec:%' and s.agent_key = any (_agents)) or s.step_key in ('consolidate', 'qa'));
    delete from public.run_steps where run_id = _run and step_key in ('consolidate_r1', 'qa_r1');
  elsif _step_key = 'consolidate' then
    _redo := array['consolidate', 'qa'];
    delete from public.run_steps where run_id = _run and step_key in ('consolidate_r1', 'qa_r1');
  elsif _step_key = 'qa' then
    _redo := array['qa'];
    delete from public.run_steps where run_id = _run and step_key in ('consolidate_r1', 'qa_r1');
  elsif _step_key = 'consolidate_r1' then
    _redo := array['consolidate_r1', 'qa_r1'];
  else
    _redo := array['qa_r1'];
  end if;

  update public.run_steps s
     set status = 'queued', attempt = 0, error_code = null, finished_at = null, narrative = null, data = null, skip_reason = null
   where s.run_id = _run and s.step_key = any (_redo);

  perform set_config('growpin.retrying', 'on', true);
  update public.runs r
     set status = 'queued', error_code = null, finished_at = null, result = null, qa_verdict = null, counts_toward_usage = true,
         not_before = null, lease_until = null, lease_token = null,
         plan = case when _step_key = 'plan' then null else r.plan end,
         questions = case when _step_key = 'plan' then null else r.questions end,
         answers = case when _step_key = 'plan' then null else r.answers end,
         context_snapshot = case when _step_key = 'plan' then null else r.context_snapshot end,
         revision_count = case when _step_key in ('consolidate_r1', 'qa_r1') then r.revision_count else 0 end,
         -- Each re-run gets a fresh budget on top of what the run has already spent.
         cost_ceiling_usd = greatest(r.cost_ceiling_usd,
           (select coalesce(sum(cost_usd), 0) from public.run_steps where run_id = _run) + private.default_run_cost_ceiling_usd())
   where r.id = _run;
  perform set_config('growpin.retrying', 'off', true);
  perform private.log_audit(_r.agency_id, 'run.rerun', 'run', _run::text, jsonb_build_object('from', _step_key));
end $$;

revoke execute on function public.rerun_run_from(uuid, text) from public, anon;
grant execute on function public.rerun_run_from(uuid, text) to authenticated;
