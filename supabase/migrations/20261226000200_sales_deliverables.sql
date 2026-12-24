-- New sales and business development deliverables, and a go-to-market plan with sales in it.
--   optional_agents: specialists that also work on a deliverable when they are on the project's team.
--                    core_agents must be on the team; without an optional one the deliverable is still made.
--   required_inputs: profile fields a deliverable needs answered before it starts. The start dialog asks
--                    for those the profile lacks, and start_run checks them again.
alter table public.deliverable_types
  add column optional_agents text[] not null default '{}',
  add column required_inputs text[] not null default '{}';

update public.deliverable_types set sort_order = 8, updated_at = now() where key = 'custom';
insert into public.deliverable_types (key, name_en, name_ar, core_agents, optional_agents, expected_parts, layout_key, sort_order) values
  ('sales_plan', 'Sales plan', 'خطة المبيعات',
    '{sales_planner,commercial}', '{b2b_sales,crm_automation}', '{metrics,charts,roadmap}', 'plan', 5),
  ('sales_enablement', 'Sales enablement kit', 'حزمة تمكين المبيعات',
    '{sales_enablement}', '{b2b_sales,creative}', '{metrics,charts,roadmap}', 'plan', 6),
  ('business_development', 'Business development plan', 'خطة تطوير الأعمال',
    '{partnerships,commercial}', '{b2b_sales,sales_planner}', '{metrics,charts,roadmap}', 'plan', 7);
update public.deliverable_types
   set core_agents = '{strategy,commercial,sales_planner}', optional_agents = '{paid_media,content_social,partnerships}', updated_at = now()
 where key = 'go_to_market';

-- A lead generation plan is always 90 days, so it does not ask for the period. A calendar has its own
-- questions, a kit of sales materials needs no budget or target, and for a custom brief the managers ask
-- about what the brief says.
update public.deliverable_types t set required_inputs = v.f::text[]
  from (values
    ('lead_gen_90', '{target,budget,currency}'),
    ('paid_ads', '{plan_period,target,budget,currency}'),
    ('go_to_market', '{plan_period,target,budget,currency,sales_cycle,sales_process}'),
    ('sales_plan', '{plan_period,target,budget,currency,sales_cycle,sales_process}'),
    ('sales_enablement', '{currency,sales_cycle,sales_process}'),
    ('business_development', '{plan_period,target,budget,currency,sales_cycle,sales_process}')
  ) v(k, f) where t.key = v.k;

-- As in 20261225000100, and the inputs.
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
     or cardinality(_req) > 20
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
  -- What the work needs to know: an answer, or "I don't have this" (source 'missing'). Asked before anything is paid for.
  if exists (select 1 from public.deliverable_types t, unnest(t.required_inputs) f
              where t.key = _type
                and not exists (select 1 from public.client_facts c where c.client_id = _client and c.field = f)) then
    raise exception 'GP:inputs_missing';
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

-- As in 20261123000100, and the optional specialists. Null keeps them as they are.
drop function public.admin_update_deliverable_type(text, text[], boolean);
create function public.admin_update_deliverable_type(_key text, _core_agents text[], _active boolean, _optional_agents text[] default null) returns void
language plpgsql security definer set search_path = '' as $$
declare _optional text[];
begin
  perform private.require_platform_admin();
  -- One that becomes core is no longer optional.
  select coalesce(_optional_agents, array(select o from unnest(t.optional_agents) o where not (o = any (_core_agents))))
    into _optional from public.deliverable_types t where t.key = _key;
  if _core_agents is null or _active is null
     or cardinality(_core_agents || _optional) <> (select count(distinct r) from unnest(_core_agents || _optional) r)
     or exists (select 1 from unnest(_core_agents || _optional) r
                where not exists (select 1 from public.agents a where a.key = r and a.kind = 'specialist')) then
    raise exception 'GP:invalid_input';
  end if;
  update public.deliverable_types
     set core_agents = _core_agents, optional_agents = _optional, active = _active, updated_at = now()
   where key = _key;
  if not found then raise exception 'GP:not_found'; end if;
  perform private.log_audit(null, 'deliverable_type.updated', 'deliverable_type', _key,
    jsonb_build_object('core_agents', _core_agents, 'optional_agents', _optional, 'active', _active));
end $$;
revoke execute on function public.admin_update_deliverable_type(text, text[], boolean, text[]) from public, anon;
grant execute on function public.admin_update_deliverable_type(text, text[], boolean, text[]) to authenticated;
