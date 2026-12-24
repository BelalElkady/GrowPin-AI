-- The Sales Manager and the Business Development Manager do the work that two specialists did: the sales
-- material and training (Sales Enablement) and the partner plan (Partnerships). The two agents are switched
-- off, not deleted: older runs, reports and prompt versions point to them.
--   managers: the managers a deliverable needs whoever is on the project's team. Managers are never chosen.
alter table public.deliverable_types
  add column managers text[] not null default '{}' check (managers <@ array['marketing', 'sales', 'bizdev']);

update public.agents set active = false, updated_at = now() where key in ('sales_enablement', 'partnerships');
update public.agents a set name_en = v.en, name_ar = v.ar, updated_at = now()
  from (values
    ('sales_enablement', 'Sales Manager: scripts and training (earlier runs)', 'مدير المبيعات: نصوص البيع والتدريب (تشغيلات سابقة)'),
    ('partnerships', 'Business Development Manager: partners (earlier runs)', 'مدير تطوير الأعمال: الشركاء (تشغيلات سابقة)')
  ) v(k, en, ar) where a.key = v.k;

-- Lists of agents ---------------------------------------------------------------------------------
create function private.without_agents(_list text[], _gone text[]) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(a order by n), '{}') from unnest(_list) with ordinality x(a, n) where not (a = any (_gone)) $$;
revoke execute on function private.without_agents(text[], text[]) from public, anon, authenticated;

update public.deliverable_types
   set core_agents = private.without_agents(core_agents, '{sales_enablement,partnerships}'),
       optional_agents = private.without_agents(optional_agents, '{sales_enablement,partnerships}'),
       managers = case key when 'sales_enablement' then '{sales}'::text[] when 'business_development' then '{bizdev}'::text[] else managers end,
       updated_at = now()
 where core_agents || optional_agents && '{sales_enablement,partnerships}'::text[] or key in ('sales_enablement', 'business_development');

-- A team that held only the consultant and one of the two is left with the consultant: its managers still
-- work. set_project_team keeps asking for a specialist.
do $$
declare _c text;
begin
  for _c in select conname from pg_constraint
             where conrelid = 'public.clients'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ 'cardinality\(team\)' loop
    execute format('alter table public.clients drop constraint %I', _c);
  end loop;
end $$;
alter table public.clients add constraint clients_team_check check (cardinality(team) between 1 and 20);
update public.clients set team = private.without_agents(team, '{sales_enablement,partnerships}')
 where team && '{sales_enablement,partnerships}'::text[];

-- Prompts -----------------------------------------------------------------------------------------------
-- Added to each ACTIVE prompt as a new version, so admin edits are kept and the earlier one is a click away.
do $migration$
declare
  _marker constant text := '--- OWN WORK v1 ---';
  _brief constant text := $p$

--- OWN WORK v1 ---
You also do work of your own: you take the commercial plan and apply it with customers. "YOUR ROLE IN THIS RUN" in the input says what you make yourself.
- Never add a step for your own work, and never name an agent for it. When you have no specialists in the run, return no steps and no omissions.
- Plan for it all the same: list the gaps that stand in its way, and ask a question when it cannot responsibly be done without the answer.$p$;
  _shared constant text := $p$

--- OWN WORK v1 ---
When the input has the section "YOUR OWN WORK IN THIS RUN", you take the commercial plan and apply it with customers yourself. Then:
- Your own work is part of the narrative, under its own headings after the summary. The limit of about 300 words is for the summary and your specialists' part; your own work may add up to about 900 words. Put long lists in Markdown tables.
- Use the prices, margins, discounts and commissions in the Commercial Consultant's work when it is in the input. Where it gives none, mark the figure as an assumption or as unknown.
- Your own work also carries metrics, activities and roadmap items, and at least one chart, with honest origins.
- With no specialists in the run there is nothing to check or merge: the report rests on the evidence and your own work.
$p$;
  _craft constant jsonb := jsonb_build_object(
    'sales_combine', $p$
Your own craft, the sales material:
- Write the material itself, ready to use, not a description of it: the value proposition in one line, a short opening for a call and for a WhatsApp message, the discovery questions, and the reply to each common objection.
- Build it on the client's real offer, prices and customers. Every claim must rest on the evidence; where proof is missing (a case, a figure, a certificate), leave a marked gap that says what to collect. Never write a testimonial, a customer name or a result that is not in the evidence.
- Compare with the alternatives the customer considers, including doing nothing. Use a named competitor only for facts the evidence gives.
- Match each piece to a stage of the sale and a type of customer, so the team knows when to use it. Use a table for this.
- Write customer-facing lines in the language and the level of formality these customers use. In Arabic, write them as a person in that market would say them.
- Plan the training: who learns what, in which order and in how many hours, how you check it on real calls, and how you will know the material is used and works.$p$,
    'bizdev_combine', $p$
Your own craft, the partner plan:
- Start from the customer: who already has the trust or the attention of the people this client wants, and what that partner would gain. This applies to a business that sells to companies and to one that sells to people.
- Define three to five partner types in order of priority, each with the reason, the profile of a good partner, how many exist or could be approached (as an assumption when the evidence does not say) and the effort to win one.
- Name a real company only when it appears in the evidence. Otherwise describe the kind of company and say how to build the list. Never present anyone as interested, agreed or already a partner unless the evidence says so.
- Design the offer to each type: what each side gives and gets, the commission, discount or revenue share, checked against the margin when it is known and marked as an assumption when it is not.
- Lay out the steps from first contact to the first sale through a partner: the approach, the meeting, a small pilot, the agreement and the support the partner needs, with the owner and the time each takes.
- Set the numbers: partners approached, signed and active, and the leads, sales and cost expected from them. Signing is not success; an active partner is.
- Note what to settle in an agreement (territory, exclusivity, prices, ownership of the customer, how to end it) without giving legal advice, and the risks of depending on a partner.$p$);
  _p record;
  _new text;
  _v int;
begin
  for _p in select a.key, pv.body from public.agents a
              join public.prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
             where a.key in ('sales_brief', 'bizdev_brief', 'sales_combine', 'bizdev_combine', 'sales_planner') loop
    _new := case
      when _p.key = 'sales_planner' then replace(_p.body, 'belong to Sales Enablement', 'belong to the Sales Manager')
      when position(_marker in _p.body) > 0 then _p.body
      when _p.key in ('sales_brief', 'bizdev_brief') then _p.body || _brief
      else _p.body || _shared || (_craft ->> _p.key) end;
    if _new = _p.body then continue; end if;
    select coalesce(max(version), 0) + 1 into _v from public.prompt_versions where agent_key = _p.key;
    insert into public.prompt_versions (agent_key, version, body, note)
    values (_p.key, _v, _new, 'The sales and business development managers do the work themselves');
    update public.agents set active_version = _v, updated_at = now() where key = _p.key;
  end loop;
end
$migration$;

-- Re-runs ------------------------------------------------------------------------------------------------
-- As in 20261225000100, and a manager who does work of its own waits for the consultant: its report needs
-- the consultant's work, and is written again when that is.
create or replace function public.rerun_run_from(_run uuid, _step_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _agent text; _e record; _agents text[]; _grew boolean; _redo text[] := '{}'; _need text[] := '{}'; _managers text[]; _manager text; _hands_on text[];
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
  -- The managers who do work of their own, from the consultant's. A plan made before that names none.
  _hands_on := array(select jsonb_array_elements_text(coalesce(_r.plan -> 'handsOn', '[]'::jsonb)));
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
      _need := _need || array(select 'spec:' || (p ->> 'agent') from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p where p ->> 'by' = _manager
        or (p ->> 'agent' = 'commercial' and _manager = any (_hands_on)));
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
                          where p ->> 'agent' = any (_agents))
       or ('commercial' = any (_agents) and s.step_key in (select 'combine:' || m from unnest(_hands_on) m)));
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
