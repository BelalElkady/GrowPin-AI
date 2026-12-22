-- Posts from a finished calendar. A run can be re-run in place under the same id, which replaces
-- its calendar, so the run counts its calendars and a post remembers which one it came from.

alter table public.runs add column calendar_version int not null default 1;

-- A new plan, new dates or new posts are a new calendar; a new summary or check is not, and neither
-- is retrying a failed run. Otherwise as in 20261214000100_channel_calendars.sql.
create or replace function public.rerun_run_from(_run uuid, _step_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _agent text; _e record; _agents text[]; _grew boolean; _redo text[] := '{}'; _need text[] := '{}';
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.type_key, r.status, r.counts_toward_usage, r.plan, r.options into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if not private.run_is_finished(_r.status) then raise exception 'GP:invalid_input'; end if;
  if _step_key is null or _step_key !~ '^(plan|spec:[a-z0-9_]+|calendar|consolidate|qa|consolidate_r1|qa_r1)$' then raise exception 'GP:invalid_input'; end if;
  -- A box that never started (a cancelled run) is a fine place to start from; a specialist must be in the plan.
  _agent := case when _step_key like 'spec:%' then substr(_step_key, 6) end;
  if _agent is not null
     and not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key = _step_key)
     and not exists (select 1 from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p where p ->> 'agent' = _agent) then
    raise exception 'GP:invalid_input';
  end if;
  if _step_key = 'calendar' and not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key like 'cal:%') then
    raise exception 'GP:invalid_input';
  end if;

  -- Every step before the chosen one must have finished successfully: the plan, the specialists it
  -- waits for (or, from the calendar on, all of them), the posts, and the earlier consolidation or QA.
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
      if _step_key <> 'calendar' then
        _need := _need || array(select s.step_key from public.run_steps s where s.run_id = _run and s.step_key like 'cal:%');
      end if;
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
    -- The posts are written from the dates the specialists plan, and may be a different number.
    delete from public.run_steps where run_id = _run and (step_key in ('consolidate_r1', 'qa_r1') or step_key like 'cal:%');
  elsif _step_key = 'calendar' then
    select coalesce(array_agg(s.step_key), '{}') || array['qa'] into _redo from public.run_steps s
     where s.run_id = _run and s.step_key like 'cal:%';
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
         calendar_version = r.calendar_version + case when _step_key in ('plan', 'calendar') or _step_key like 'spec:%' then 1 else 0 end,
         -- Each re-run gets a fresh budget on top of what the run has already spent.
         cost_ceiling_usd = greatest(r.cost_ceiling_usd,
           (select coalesce(sum(cost_usd), 0) from public.run_steps where run_id = _run)
             + greatest(private.run_cost_ceiling_usd(_r.type_key), private.blog_cost_ceiling_usd(_r.options)))
   where r.id = _run;
  perform set_config('growpin.retrying', 'off', true);
  perform private.log_audit(_r.agency_id, 'run.rerun', 'run', _run::text, jsonb_build_object('from', _step_key));
end $$;

-- Makes drafts from chosen entries of a run's calendar, by their place in it (from 1). The text is
-- read from the run's own result, never taken from the browser; report edits do not change the
-- calendar. A place means something only in the calendar it was chosen from, so _version names that
-- one and a page from before a re-run adds nothing. An entry already added from this calendar is
-- skipped. The quality check rules are those of sharing. Returns the number of posts created.
create function public.add_calendar_posts(_run uuid, _version int, _positions int[], _override boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare _r record; _calendar jsonb; _language text; _entry jsonb; _channel text; _content jsonb; _pos int; _rows int; _count int := 0;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.result, r.qa_verdict, r.options, r.calendar_version into _r
    from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _version is distinct from _r.calendar_version then raise exception 'GP:report_conflict'; end if;
  if _r.result is null or _r.qa_verdict is null then raise exception 'GP:invalid_input'; end if;
  if _r.qa_verdict = 'blocked' then raise exception 'GP:share_blocked'; end if;
  if _r.qa_verdict <> 'pass' and coalesce(_override, false) is not true then raise exception 'GP:share_needs_override'; end if;

  -- The consolidator's whole answer is saved under "data"; older results hold the calendar one level up.
  _calendar := coalesce(_r.result #> '{data,data,calendar}', _r.result #> '{data,calendar}');
  if jsonb_typeof(_calendar) is distinct from 'array' then raise exception 'GP:invalid_input'; end if;
  if coalesce(cardinality(_positions), 0) = 0
     or exists (select 1 from unnest(_positions) p where p is null or p < 1 or p > jsonb_array_length(_calendar))
  then raise exception 'GP:invalid_input'; end if;
  -- Calendars made before channels mix several platforms, which a post cannot.
  if exists (select 1 from jsonb_array_elements(_calendar) e where not private.valid_post_content(e ->> 'channel_key', '{}')) then
    raise exception 'GP:calendar_mixed';
  end if;
  _language := _r.options ->> 'language';

  for _pos in select distinct p from unnest(_positions) p order by p loop
    _entry := _calendar -> (_pos - 1);
    _channel := _entry ->> 'channel_key';
    -- Only the parts a post has, and only those that say something.
    select coalesce(jsonb_object_agg(e.key, e.value), '{}') into _content
      from jsonb_each(_entry) e
     where jsonb_typeof(e.value) = 'string' and e.value #>> '{}' ~ '\S'
       and private.valid_post_content(_channel, jsonb_build_object(e.key, e.value));
    if not private.valid_post_content(_channel, _content) then raise exception 'GP:invalid_input'; end if;
    insert into public.posts (agency_id, client_id, channel, language, content, scheduled_on, source_run_id, source_calendar_version, source_position, created_by)
    values (_r.agency_id, _r.client_id, _channel, _language, _content, (_entry ->> 'date')::date, _run, _r.calendar_version, _pos, auth.uid())
    on conflict (source_run_id, source_calendar_version, source_position) where source_run_id is not null do nothing;
    get diagnostics _rows = row_count;
    _count := _count + _rows;
  end loop;

  if _count > 0 then
    perform private.log_audit(_r.agency_id, 'post.added_from_calendar', 'run', _run::text,
      jsonb_build_object('count', _count, 'calendar_version', _r.calendar_version));
    if _r.qa_verdict <> 'pass' then
      perform private.log_audit(_r.agency_id, 'post.qa_override', 'run', _run::text, jsonb_build_object('qa_verdict', _r.qa_verdict));
    end if;
  end if;
  return _count;
end $$;

revoke execute on function public.add_calendar_posts(uuid, int, int[], boolean) from public, anon;
grant execute on function public.add_calendar_posts(uuid, int, int[], boolean) to authenticated;
