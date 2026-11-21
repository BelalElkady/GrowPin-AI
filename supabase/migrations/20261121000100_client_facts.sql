-- Client knowledge base: facts with source labels. Writes go through RPCs only.

create type public.fact_source as enum (
  'verified', 'client_provided', 'from_document', 'from_data_file', 'from_website',
  'assumption', 'ai_suggestion', 'missing', 'outdated'
);

create table public.client_facts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  field text not null check (field ~ '^[a-z_]{1,64}$'),
  value jsonb,
  source public.fact_source not null,
  source_ref jsonb,
  contributed_by uuid not null references auth.users,
  updated_at timestamptz not null default now(),
  unique (client_id, field),
  check ((source = 'missing') = (value is null)),
  check (value is null or pg_column_size(value) <= 16384)
);

alter table public.client_facts enable row level security;
create policy client_facts_select on public.client_facts
  for select to authenticated using (public.can_access_client(client_id));
grant select on public.client_facts to authenticated;

-- set_client_fact -------------------------------------------------------------
-- from_* labels need a reference to an item of the same client. The document, data file and
-- website snapshot tables arrive in later migrations, which replace this function to add the
-- lookups. Until then every from_* label is rejected.
create function public.set_client_fact(
  _client uuid, _field text, _value jsonb, _source public.fact_source, _source_ref jsonb default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _source = 'ai_suggestion' then raise exception 'GP:invalid_input'; end if;
  if _source in ('verified', 'client_provided', 'assumption', 'outdated', 'missing')
     and _source_ref is not null then
    raise exception 'GP:invalid_input';
  end if;
  if _source in ('from_document', 'from_data_file', 'from_website') then
    raise exception 'GP:invalid_input';
  end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  insert into public.client_facts (agency_id, client_id, field, value, source, source_ref, contributed_by)
  values (_agency, _client, _field, _value, _source, _source_ref, auth.uid())
  on conflict (client_id, field) do update
    set value = excluded.value, source = excluded.source, source_ref = excluded.source_ref,
        contributed_by = excluded.contributed_by, updated_at = now();
  perform private.log_audit(_agency, 'fact.set', 'client', _client::text,
    jsonb_build_object('field', _field, 'source', _source));
end $$;

-- clear_client_fact -----------------------------------------------------------
create function public.clear_client_fact(_client uuid, _field text) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  delete from public.client_facts where client_id = _client and field = _field;
  perform private.log_audit(_agency, 'fact.cleared', 'client', _client::text,
    jsonb_build_object('field', _field));
end $$;

revoke execute on function
  public.set_client_fact(uuid, text, jsonb, public.fact_source, jsonb),
  public.clear_client_fact(uuid, text)
from public, anon;
grant execute on function
  public.set_client_fact(uuid, text, jsonb, public.fact_source, jsonb),
  public.clear_client_fact(uuid, text)
to authenticated;
