-- M3a: AI agent registry, immutable prompt versions and the AI call log. Platform admins only:
-- agency users never read prompts. Writes go through admin-only RPCs.

create type public.agent_kind as enum ('planner', 'specialist', 'consolidator', 'qa', 'digest');

create table public.agents (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  kind public.agent_kind not null,
  name_en text not null,
  name_ar text not null,
  description_en text not null,
  description_ar text not null,
  model text not null check (model ~ '^[a-z0-9][a-z0-9._-]*/[a-z0-9][a-z0-9._:-]*$' and length(model) <= 100),
  max_tokens int not null check (max_tokens between 256 and 32000),
  temperature numeric(3, 2) not null check (temperature between 0 and 2),
  active boolean not null default true,
  active_version int,
  sort_order int not null default 0,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users on delete set null,
  check (active or kind = 'specialist')
);

create table public.prompt_versions (
  agent_key text not null references public.agents on delete cascade,
  version int not null check (version >= 1),
  body text not null check (length(body) between 1 and 60000),
  note text check (note is null or length(note) <= 500),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (agent_key, version)
);

create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  purpose text not null check (purpose in ('admin_test', 'digest', 'run_step')),
  agency_id uuid references public.agencies on delete set null,
  client_id uuid references public.clients on delete set null,
  agent_key text,
  prompt_version int,
  model text not null,
  tokens_in int not null default 0,
  tokens_out int not null default 0,
  cost_usd numeric(12, 6),
  latency_ms int not null default 0,
  outcome text not null check (outcome ~ '^[a-z_]{1,32}$'),
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

alter table public.agents enable row level security;
alter table public.prompt_versions enable row level security;
alter table public.ai_calls enable row level security;
create policy agents_select on public.agents for select to authenticated using (public.is_platform_admin());
create policy prompt_versions_select on public.prompt_versions for select to authenticated using (public.is_platform_admin());
create policy ai_calls_select on public.ai_calls for select to authenticated using (public.is_platform_admin());
grant select on public.agents, public.prompt_versions, public.ai_calls to authenticated;

-- Shared guard: the caller must be a signed-in platform admin.
create function private.require_platform_admin() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_platform_admin() then raise exception 'GP:not_allowed'; end if;
end $$;
revoke execute on function private.require_platform_admin() from public, anon, authenticated;

create function public.admin_update_agent(
  _key text, _model text, _max_tokens int, _temperature numeric, _active boolean
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  update public.agents
     set model = _model, max_tokens = _max_tokens, temperature = _temperature, active = _active,
         updated_at = now(), updated_by = auth.uid()
   where key = _key;
  if not found then raise exception 'GP:not_found'; end if;
  perform private.log_audit(null, 'agent.updated', 'agent', _key,
    jsonb_build_object('model', _model, 'max_tokens', _max_tokens, 'temperature', _temperature, 'active', _active));
exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
  raise exception 'GP:invalid_input';
end $$;

create function public.admin_save_prompt(_key text, _body text, _note text, _activate boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare _v int;
begin
  perform private.require_platform_admin();
  perform 1 from public.agents where key = _key for update;
  if not found then raise exception 'GP:not_found'; end if;
  if _body is null or length(btrim(_body)) = 0 or length(_body) > 60000
     or (_note is not null and length(_note) > 500) then
    raise exception 'GP:invalid_input';
  end if;
  select coalesce(max(version), 0) + 1 into _v from public.prompt_versions where agent_key = _key;
  insert into public.prompt_versions (agent_key, version, body, note, created_by)
  values (_key, _v, _body, nullif(btrim(_note), ''), auth.uid());
  if _activate then
    update public.agents set active_version = _v, updated_at = now(), updated_by = auth.uid() where key = _key;
  end if;
  perform private.log_audit(null, 'prompt.saved', 'agent', _key,
    jsonb_build_object('agent', _key, 'version', _v, 'activated', coalesce(_activate, false)));
  return _v;
end $$;

create function public.admin_activate_prompt(_key text, _version int) returns void
language plpgsql security definer set search_path = '' as $$
declare _prev int;
begin
  perform private.require_platform_admin();
  select active_version into _prev from public.agents where key = _key for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not exists (select 1 from public.prompt_versions where agent_key = _key and version = _version) then
    raise exception 'GP:not_found';
  end if;
  update public.agents set active_version = _version, updated_at = now(), updated_by = auth.uid() where key = _key;
  perform private.log_audit(null, 'prompt.activated', 'agent', _key,
    jsonb_build_object('agent', _key, 'version', _version, 'previous', _prev));
end $$;

create function public.admin_record_test_call(
  _agent text, _version int, _model text, _tokens_in int, _tokens_out int, _cost numeric,
  _latency int, _outcome text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  perform private.require_platform_admin();
  insert into public.ai_calls (purpose, agent_key, prompt_version, model, tokens_in, tokens_out, cost_usd,
    latency_ms, outcome, created_by)
  values ('admin_test', _agent, _version, _model, greatest(coalesce(_tokens_in, 0), 0),
    greatest(coalesce(_tokens_out, 0), 0), _cost, greatest(coalesce(_latency, 0), 0), _outcome, auth.uid())
  returning id into _id;
  return _id;
exception when check_violation then
  raise exception 'GP:invalid_input';
end $$;

revoke execute on function
  public.admin_update_agent(text, text, int, numeric, boolean),
  public.admin_save_prompt(text, text, text, boolean),
  public.admin_activate_prompt(text, int),
  public.admin_record_test_call(text, int, text, int, int, numeric, int, text)
from public, anon;
grant execute on function
  public.admin_update_agent(text, text, int, numeric, boolean),
  public.admin_save_prompt(text, text, text, boolean),
  public.admin_activate_prompt(text, int),
  public.admin_record_test_call(text, int, text, int, int, numeric, int, text)
to authenticated;
