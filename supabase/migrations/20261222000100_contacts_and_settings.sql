-- Client contacts, the per-client internal review switch and the agency's time zone. A contact's
-- name, role and language are readable by anyone who can see the client; email and phone live in
-- their own table so that only editors read them (viewers and support access do not).

create table public.client_contacts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  role text not null default '' check (char_length(role) <= 120),
  language text not null check (language in ('ar', 'en')),
  created_at timestamptz not null default now()
);
create index client_contacts_client_idx on public.client_contacts (client_id, created_at);

create table public.client_contact_details (
  contact_id uuid primary key references public.client_contacts on delete cascade,
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  email text check (char_length(email) <= 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+$'),
  phone text check (phone ~ '^\+[0-9]{8,15}$')
);
create index client_contact_details_client_idx on public.client_contact_details (client_id);

alter table public.client_contacts enable row level security;
alter table public.client_contact_details enable row level security;
create policy client_contacts_select on public.client_contacts for select to authenticated
  using (public.can_access_client(client_id));
create policy client_contact_details_select on public.client_contact_details for select to authenticated
  using (public.can_edit_client(client_id));
grant select on public.client_contacts, public.client_contact_details to authenticated;

-- Neither column is in the update grants: both change only through the RPCs below.
alter table public.clients add column internal_review boolean not null default false;
-- Null means not set: UTC is used.
alter table public.agencies add column time_zone text;

create function public.save_client_contact(
  _client uuid, _id uuid, _name text, _role text, _language text, _email text, _phone text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  _agency uuid; _contact uuid;
  _n text := btrim(coalesce(_name, ''));
  _r text := btrim(coalesce(_role, ''));
  _e text := nullif(btrim(coalesce(_email, '')), '');
  _p text := nullif(btrim(coalesce(_phone, '')), '');
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if _agency is null then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if char_length(_n) not between 1 and 120 or char_length(_r) > 120
     or _language is null or _language not in ('ar', 'en')
     or (_e is not null and (char_length(_e) > 254 or _e !~ '^[^@[:space:]]+@[^@[:space:]]+$'))
     or (_p is not null and _p !~ '^\+[0-9]{8,15}$')
  then raise exception 'GP:invalid_input'; end if;
  if _id is null then
    insert into public.client_contacts (agency_id, client_id, name, role, language)
    values (_agency, _client, _n, _r, _language)
    returning id into _contact;
  else
    update public.client_contacts set name = _n, role = _r, language = _language
     where id = _id and client_id = _client
    returning id into _contact;
    if _contact is null then raise exception 'GP:not_found'; end if;
  end if;
  insert into public.client_contact_details (contact_id, agency_id, client_id, email, phone)
  values (_contact, _agency, _client, _e, _p)
  on conflict (contact_id) do update set email = excluded.email, phone = excluded.phone;
  return _contact;
end $$;

create function public.delete_client_contact(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _client uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select k.client_id into _client from public.client_contacts k where k.id = _id for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  delete from public.client_contacts where id = _id;
end $$;

create function public.set_client_internal_review(_client uuid, _on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client for no key update;
  if _agency is null then raise exception 'GP:not_found'; end if;
  if not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  if _on is null then raise exception 'GP:invalid_input'; end if;
  update public.clients set internal_review = _on where id = _client;
  perform private.log_audit(_agency, 'client.internal_review', 'client', _client::text, jsonb_build_object('on', _on));
end $$;

create function public.set_agency_time_zone(_agency uuid, _zone text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = _zone) then raise exception 'GP:invalid_input'; end if;
  update public.agencies set time_zone = _zone where id = _agency;
  perform private.log_audit(_agency, 'agency.time_zone', 'agency', _agency::text, jsonb_build_object('zone', _zone));
end $$;

revoke execute on function
  public.save_client_contact(uuid, uuid, text, text, text, text, text), public.delete_client_contact(uuid),
  public.set_client_internal_review(uuid, boolean), public.set_agency_time_zone(uuid, text)
from public, anon;
grant execute on function
  public.save_client_contact(uuid, uuid, text, text, text, text, text), public.delete_client_contact(uuid),
  public.set_client_internal_review(uuid, boolean), public.set_agency_time_zone(uuid, text)
to authenticated;
