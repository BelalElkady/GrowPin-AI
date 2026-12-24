-- The team's hierarchy. A new run (except a calendar) goes: the Commercial Director gives each needed
-- manager a direction ('plan'), the managers brief their specialists ('brief:<department>'), the
-- specialists work ('spec:<agent>'), each manager checks and combines its department ('combine:<department>',
-- only with two or more managers), and the final report ('consolidate') is written by the Commercial
-- Director, or by the manager when there is only one. Then the quality check, as before.
-- runs.plan then has "managers" and, on each step, "by" (the department it belongs to).

-- 1: one Director plans and consolidates (every run before this, and calendars). 2: with managers.
-- A run keeps the flow it started with, for its re-runs too.
alter table public.runs add column flow smallint not null default 1 check (flow in (1, 2));

-- As in 20261223000200, and the run's flow.
create or replace function public.start_run(_client uuid, _type text, _language text, _brief text, _requested text[], _options jsonb default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare _c record; _id uuid; _req text[] := coalesce(_requested, '{}'); _core text[];
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if not exists (select 1 from public.deliverable_types t where t.key = _type and t.active)
     or _language is null or _language not in ('en', 'ar')
     or char_length(coalesce(_brief, '')) > 8000
     or cardinality(_req) > 10
     or exists (select 1 from unnest(_req) r
                where not exists (select 1 from public.agents a where a.key = r and a.kind = 'specialist' and a.active))
     or (_options is not null and (_type <> 'content_calendar' or not private.valid_calendar_options(_options))) then
    raise exception 'GP:invalid_input';
  end if;
  select c.agency_id, c.team, c.setup_completed_at into _c from public.clients c where c.id = _client;
  if _c.setup_completed_at is null then raise exception 'GP:setup_incomplete'; end if;
  if _c.team is not null then
    select case when _type = 'content_calendar' then array['content_social'] else t.core_agents end
      into _core from public.deliverable_types t where t.key = _type;
    -- A core agent switched off by the platform cannot be added to a team, so it is not asked for.
    if exists (select 1 from unnest(_req || _core) k
               join public.agents a on a.key = k and a.active
               where not (k = any (_c.team))) then
      raise exception 'GP:agent_not_on_team';
    end if;
  end if;
  insert into public.runs (agency_id, client_id, type_key, language, brief, requested_agents, options, team, flow, cost_ceiling_usd, created_by)
  values (_c.agency_id, _client, _type, _language, coalesce(_brief, ''),
    array(select distinct r from unnest(_req) r order by r), _options, _c.team, case when _type = 'content_calendar' then 1 else 2 end,
    private.default_run_cost_ceiling_usd(), auth.uid())
  returning id into _id;
  perform private.log_audit(_c.agency_id, 'run.started', 'run', _id::text,
    jsonb_build_object('client_id', _client, 'type', _type, 'language', _language, 'options', _options));
  return _id;
end $$;

-- As in 20261222000300, with the managers' steps.
create or replace function public.rerun_run_from(_run uuid, _step_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _agent text; _e record; _agents text[]; _grew boolean; _redo text[] := '{}'; _need text[] := '{}'; _managers text[]; _manager text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.type_key, r.status, r.counts_toward_usage, r.plan, r.options, r.flow into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if not private.run_is_finished(_r.status) then raise exception 'GP:invalid_input'; end if;
  if _step_key is null or _step_key !~ '^(plan|brief:(marketing|sales|bizdev)|spec:[a-z0-9_]+|calendar|combine:(marketing|sales|bizdev)|consolidate|qa|consolidate_r1|qa_r1)$' then raise exception 'GP:invalid_input'; end if;
  -- A box that never started (a cancelled run) is a fine place to start from; a specialist must be in the plan.
  _agent := case when _step_key like 'spec:%' then substr(_step_key, 6) end;
  if _agent is not null
     and not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key = _step_key)
     and not exists (select 1 from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p where p ->> 'agent' = _agent) then
    raise exception 'GP:invalid_input';
  end if;
  -- A manager's box: its own step is there, or the plan has that manager (its report only when there are several).
  _managers := array(select jsonb_array_elements_text(coalesce(_r.plan -> 'managers', '[]'::jsonb)));
  _manager := case when _step_key like 'brief:%' or _step_key like 'combine:%' then split_part(_step_key, ':', 2) end;
  if _manager is not null
     and not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key = _step_key)
     and not (_manager = any (_managers) and (_step_key like 'brief:%' or cardinality(_managers) > 1)) then
    raise exception 'GP:invalid_input';
  end if;
  if _step_key = 'calendar' and not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key like 'cal:%') then
    raise exception 'GP:invalid_input';
  end if;

  -- Every step before the chosen one must have finished successfully: the plan, the specialists it
  -- waits for (or, from the calendar on, all of them), the posts, and the earlier consolidation or QA.
  -- With managers: their briefs too, a manager's report needs its own specialists, and the final
  -- report needs every manager's.
  if _step_key <> 'plan' then
    _need := array['plan'];
    if _step_key not like 'brief:%' then
      -- The managers' briefs become one plan; until then nothing after them can run.
      if _r.flow = 2 and _r.plan is null then raise exception 'GP:previous_step_incomplete'; end if;
      _need := _need || array(select 'brief:' || m from unnest(_managers) m);
    end if;
    if _step_key like 'brief:%' then
      null;
    elsif _step_key like 'combine:%' then
      _need := _need || array(select 'spec:' || (p ->> 'agent') from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p where p ->> 'by' = _manager);
    elsif _step_key like 'spec:%' then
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
      if cardinality(_managers) > 1 then
        _need := _need || array(select 'combine:' || m from unnest(_managers) m);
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
  elsif _step_key like 'brief:%' then
    -- A new brief changes the plan: the specialists go. The other managers keep a brief that is done.
    select array_agg(distinct k) into _redo from (
      select _step_key as k
      union
      select s.step_key from public.run_steps s where s.run_id = _run and s.step_key like 'brief:%' and s.status <> 'completed'
    ) x;
    delete from public.run_steps where run_id = _run and step_key <> 'plan' and step_key not like 'brief:%';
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
     where s.run_id = _run and ((s.step_key like 'spec:%' and s.agent_key = any (_agents)) or s.step_key in ('consolidate', 'qa')
       or s.step_key in (select 'combine:' || (p ->> 'by') from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p
                          where p ->> 'agent' = any (_agents)));
    -- The posts are written from the dates the specialists plan, and may be a different number.
    delete from public.run_steps where run_id = _run and (step_key in ('consolidate_r1', 'qa_r1') or step_key like 'cal:%');
  elsif _step_key = 'calendar' then
    select coalesce(array_agg(s.step_key), '{}') || array['qa'] into _redo from public.run_steps s
     where s.run_id = _run and s.step_key like 'cal:%';
    delete from public.run_steps where run_id = _run and step_key in ('consolidate_r1', 'qa_r1');
  elsif _step_key like 'combine:%' then
    _redo := array[_step_key, 'consolidate', 'qa'];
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
         plan = case when _step_key = 'plan' or _step_key like 'brief:%' then null else r.plan end,
         questions = case when _step_key = 'plan' or _step_key like 'brief:%' then null else r.questions end,
         answers = case when _step_key = 'plan' or _step_key like 'brief:%' then null else r.answers end,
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

-- As in 20261215000500, and the departments' parts come before the specialists' sections.
create or replace function public.get_shared_report(_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _l record; _r record; _v record; _k record; _client text; _type record; _narr text; _data jsonb; _apx jsonb := '[]'::jsonb; _check jsonb;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into _l from public.share_links l
   where l.token = _token and l.revoked_at is null and (l.expires_at is null or l.expires_at > now());
  if not found then return null; end if;
  select r.id, r.client_id, r.type_key, r.language, r.finished_at, r.created_at, r.result, r.account_check_visible into _r from public.runs r where r.id = _l.run_id;
  if not found or _r.result is null then return null; end if;
  select * into _k from public.brand_kits k where k.agency_id = _l.agency_id;
  if not found then return null; end if;
  select c.name into _client from public.clients c where c.id = _r.client_id;
  select t.name_en, t.name_ar into _type from public.deliverable_types t where t.key = _r.type_key;
  if _l.version = 1 then
    _narr := _r.result ->> 'narrative';
    _data := _r.result -> 'data';
  else
    select v.narrative, v.data into _v from public.report_versions v where v.run_id = _l.run_id and v.version = _l.version;
    if not found then return null; end if;
    _narr := _v.narrative;
    _data := _v.data;
  end if;
  if _l.include_appendices then
    select coalesce(jsonb_agg(jsonb_build_object('agent',
             case when s.step_key like 'combine:%' then substr(s.step_key, 9) || '_manager' else substr(s.step_key, 6) end, 'narrative', s.narrative) order by s.step_key), '[]'::jsonb)
      into _apx from public.run_steps s
     where s.run_id = _l.run_id and (s.step_key like 'combine:%' or s.step_key like 'spec:%') and s.status = 'completed' and s.narrative is not null;
  end if;
  if _r.account_check_visible then
    -- Rule 21: only what the section shows, built here key by key. The step's tools, dropped count, missing
    -- list, post ids and reason never leave the database.
    select jsonb_build_object(
             'status', s.data -> 'status', 'platform', s.data -> 'platform', 'handle', s.data -> 'handle',
             'readAt', s.data -> 'readAt', 'summary', s.data -> 'summary',
             'findings', coalesce((select jsonb_agg(jsonb_build_object('text', f.v -> 'text') order by f.n)
                                     from jsonb_array_elements(case when jsonb_typeof(s.data -> 'findings') = 'array' then s.data -> 'findings' else '[]'::jsonb end)
                                          with ordinality as f(v, n)), '[]'::jsonb),
             'postsPerWeek', s.data -> 'postsPerWeek',
             'formats', coalesce((select jsonb_agg(jsonb_build_object('format', g.v -> 'format', 'posts', g.v -> 'posts', 'medianEngagement', g.v -> 'medianEngagement') order by g.n)
                                    from jsonb_array_elements(case when jsonb_typeof(s.data -> 'formats') = 'array' then s.data -> 'formats' else '[]'::jsonb end)
                                         with ordinality as g(v, n)), '[]'::jsonb))
      into _check from public.run_steps s
     where s.run_id = _l.run_id and s.step_key = 'check:account' and s.status = 'completed' and s.data ->> 'status' = 'checked';
  end if;
  update public.share_links set last_opened_at = now(), open_count = open_count + 1 where id = _l.id;
  return jsonb_build_object(
    'brand', jsonb_build_object('display_name', _k.display_name, 'primary_color', _k.primary_color, 'accent_color', _k.accent_color,
      'contact_line', _k.contact_line, 'footer_text', _k.footer_text, 'logo_light', _k.logo_light),
    'client_name', _client,
    'type', jsonb_build_object('en', coalesce(_type.name_en, _r.type_key), 'ar', coalesce(_type.name_ar, _r.type_key)),
    'language', _r.language,
    'date', coalesce(_r.finished_at, _r.created_at),
    'narrative', _narr,
    'data', _data,
    'appendices', _apx,
    'account_check', _check
  );
end $$;
