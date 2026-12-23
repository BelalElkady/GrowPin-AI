-- A client is a project to the people using the app: a guided setup that must be finished before any
-- run, and the AI team chosen for it. The table and code names stay "client".

alter table public.clients
  -- Null while the guided setup is unfinished. Clients from before the setup, and those made by
  -- create_client, count as finished.
  add column setup_completed_at timestamptz default now(),
  -- The furthest step that may be opened (1 basics to 7 review).
  add column setup_step smallint not null default 7 check (setup_step between 1 and 7),
  -- The specialists that may work on the project; null means every one.
  add column team text[] check (cardinality(team) between 2 and 20);

-- The team a run started with, so a later change never touches it or its re-runs.
alter table public.runs add column team text[];

-- Keep in step with the required fields in src/lib/knowledge/fields.ts (a unit test compares them).
create function private.setup_required_facts() returns text[]
language sql immutable set search_path = '' as $$
  select array['company', 'country', 'industry', 'business_model', 'products', 'ideal_customers', 'objectives', 'currency']
$$;
revoke execute on function private.setup_required_facts() from public, anon, authenticated;

-- create_project --------------------------------------------------------------
create function public.create_project(_agency uuid, _name text, _website text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  _id := public.create_client(_agency, _name, _website);
  update public.clients set setup_completed_at = null, setup_step = 2 where id = _id;
  return _id;
end $$;

-- save_setup_step -------------------------------------------------------------
-- Opens the step after a finished one. One step at a time, and never back.
create function public.save_setup_step(_client uuid, _step int) returns void
language plpgsql security definer set search_path = '' as $$
declare _c record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _step is null or _step not between 1 and 7 then raise exception 'GP:invalid_input'; end if;
  select setup_step, setup_completed_at into _c from public.clients where id = _client for update;
  if _step > _c.setup_step + 1 then raise exception 'GP:invalid_input'; end if;
  if _c.setup_completed_at is null and _step > _c.setup_step then
    update public.clients set setup_step = _step where id = _client;
  end if;
end $$;

-- set_project_team ------------------------------------------------------------
-- Commercial is always on the team, next to at least one other specialist.
create function public.set_project_team(_client uuid, _team text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _full text[];
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _team is null or cardinality(_team) > 20
     or exists (select 1 from unnest(_team) k
                where not exists (select 1 from public.agents a where a.key = k and a.kind = 'specialist' and a.active)) then
    raise exception 'GP:invalid_input';
  end if;
  select array_agg(distinct k order by k) into _full from unnest(_team || 'commercial'::text) k;
  if cardinality(_full) < 2 then raise exception 'GP:invalid_input'; end if;
  update public.clients set team = _full where id = _client returning agency_id into _agency;
  perform private.log_audit(_agency, 'project.team_set', 'client', _client::text, jsonb_build_object('team', _full));
end $$;

-- complete_project_setup ------------------------------------------------------
create function public.complete_project_setup(_client uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _c record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  select agency_id, team, setup_completed_at into _c from public.clients where id = _client for update;
  if _c.setup_completed_at is not null then return; end if;
  if _c.team is null
     or exists (select 1 from unnest(private.setup_required_facts()) k
                where not exists (select 1 from public.client_facts f
                                  where f.client_id = _client and f.field = k and f.source <> 'missing')) then
    raise exception 'GP:setup_incomplete';
  end if;
  update public.clients set setup_completed_at = now(), setup_step = 7 where id = _client;
  perform private.log_audit(_c.agency_id, 'project.setup_completed', 'client', _client::text);
end $$;

revoke execute on function
  public.create_project(uuid, text, text), public.save_setup_step(uuid, int),
  public.set_project_team(uuid, text[]), public.complete_project_setup(uuid)
from public, anon;
grant execute on function
  public.create_project(uuid, text, text), public.save_setup_step(uuid, int),
  public.set_project_team(uuid, text[]), public.complete_project_setup(uuid)
to authenticated;

-- active_specialists ----------------------------------------------------------
-- The names of the agents a team can be chosen from. Nothing else of the registry is readable (rule 16).
create function public.active_specialists() returns setof text
language sql stable security definer set search_path = '' as $$
  select a.key from public.agents a where a.kind = 'specialist' and a.active and auth.uid() is not null order by a.sort_order
$$;
revoke execute on function public.active_specialists() from public, anon;
grant execute on function public.active_specialists() to authenticated;

-- start_run -------------------------------------------------------------------
-- As in 20261208000200, with two more rules: the project's setup is finished, and every agent the
-- run needs is on the project's team. A content calendar is planned by its content specialist alone.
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
  insert into public.runs (agency_id, client_id, type_key, language, brief, requested_agents, options, team, cost_ceiling_usd, created_by)
  values (_c.agency_id, _client, _type, _language, coalesce(_brief, ''),
    array(select distinct r from unnest(_req) r order by r), _options, _c.team, private.default_run_cost_ceiling_usd(), auth.uid())
  returning id into _id;
  perform private.log_audit(_c.agency_id, 'run.started', 'run', _id::text,
    jsonb_build_object('client_id', _client, 'type', _type, 'language', _language, 'options', _options));
  return _id;
end $$;
