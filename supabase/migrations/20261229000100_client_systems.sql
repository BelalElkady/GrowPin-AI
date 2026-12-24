-- CRM and ERP connections: a project's HubSpot or Odoo, read with a key its owner made. The key (and the
-- Odoo sign-in name) sits in Supabase Vault and only the worker reads it back. Only totals are stored:
-- never a deal, a customer or a salesperson. The website never writes the table and never calls the
-- system: it saves the key, and the worker claims the row, reads, and records what came of it.

create table public.client_systems (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  provider text not null check (provider in ('hubspot', 'odoo')),
  -- checking: waits for a read someone asked for. attention: a person has to do something.
  status text not null default 'checking' check (status in ('checking', 'connected', 'attention')),
  -- Why the last read failed; null after a good one.
  error_code text check (error_code in ('key_refused', 'key_expired', 'access_missing', 'plan_excluded', 'blocked_address',
                                        'unreachable', 'timeout', 'rate_limited', 'bad_answer')),
  address text,
  database text,
  secret_id uuid not null,
  key_expires_on date,
  figures jsonb check (octet_length(figures::text) <= 65536),
  figures_at timestamptz,
  -- The last time a person asked for a read.
  read_requested_at timestamptz,
  -- Null: not read again until a person asks.
  next_read_at timestamptz default now(),
  failing_since timestamptz,
  -- The last reminder sent about the key's expiry: 14 or 3 days before it.
  last_reminder smallint,
  lease_until timestamptz,
  lease_token uuid,
  connected_by uuid references auth.users on delete set null,
  connected_at timestamptz not null default now(),
  unique (client_id, provider)
);
create index client_systems_agency_idx on public.client_systems (agency_id);
create index client_systems_connected_by_idx on public.client_systems (connected_by);
create index client_systems_due_idx on public.client_systems (next_read_at) where next_read_at is not null;

alter table public.client_systems enable row level security;
create policy client_systems_select on public.client_systems for select to authenticated
  using (public.can_access_client(client_id));
-- Explicit columns: the secret id, the address and the database name are not for browsers.
revoke all on public.client_systems from anon, authenticated, service_role;
grant select (id, client_id, provider, status, error_code, key_expires_on, figures, figures_at, read_requested_at, connected_at)
  on public.client_systems to authenticated;
grant select (id, client_id, provider, status, figures, figures_at) on public.client_systems to service_role;

-- A row never outlives its secret.
create trigger client_systems_secret after delete on public.client_systems
  for each row execute function private.delete_vault_secret();

-- News for the person who connected it: it stopped working, or its key is about to expire.
alter table public.notifications
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in (
    'run_waiting', 'run_completed', 'run_needs_revision', 'run_blocked', 'run_failed', 'run_cancelled',
    'post_review_needed', 'approval_answered', 'approval_expiring',
    'system_attention', 'system_key_expiring'));

-- What people do ---------------------------------------------------------------------------
-- Connects a system, or replaces the key of the one connected: its old figures go with it.
create function public.connect_client_system(
  _client uuid, _provider text, _address text, _database text, _login text, _key text, _expires_on date
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _secret uuid; _id uuid; _action text := 'system.connected';
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _provider is null or _provider not in ('hubspot', 'odoo')
     -- The key goes into a request header: visible ASCII only.
     or _key is null or _key !~ '^[!-~]+$' or char_length(_key) > 4096
     or _expires_on <= current_date
     or (_provider = 'hubspot' and num_nonnulls(_address, _database, _login) > 0)
     or (_provider = 'odoo' and (
       _address is null or _address !~ '^https?://' or char_length(_address) > 2048
       or _database is null or btrim(_database) = '' or char_length(_database) > 200 or _database ~ '[[:cntrl:]]'
       or _login is null or btrim(_login) = '' or char_length(_login) > 200 or _login ~ '[[:cntrl:]]')) then
    raise exception 'GP:invalid_input';
  end if;
  -- One at a time for a client, so two people connecting at once do not collide.
  select c.agency_id into _agency from public.clients c where c.id = _client for no key update;
  delete from public.client_systems where client_id = _client and provider = _provider;
  if found then _action := 'system.replaced'; end if;
  _secret := vault.create_secret(jsonb_build_object('key', _key, 'login', _login)::text, 'client_system:' || gen_random_uuid());
  insert into public.client_systems (agency_id, client_id, provider, address, database, secret_id, key_expires_on, connected_by)
  values (_agency, _client, _provider, _address, btrim(_database), _secret, _expires_on, auth.uid())
  returning id into _id;
  perform private.log_audit(_agency, _action, 'client', _client::text, jsonb_build_object('provider', _provider));
  return _id;
end $$;

create function public.request_system_refresh(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _s record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select s.client_id, s.read_requested_at into _s from public.client_systems s where s.id = _id for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_s.client_id) then raise exception 'GP:not_allowed'; end if;
  if _s.read_requested_at > now() - interval '5 minutes' then raise exception 'GP:rate_limited'; end if;
  update public.client_systems set status = 'checking', read_requested_at = now(), next_read_at = now() where id = _id;
end $$;

create function public.disconnect_client_system(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _s record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select s.agency_id, s.client_id, s.provider into _s from public.client_systems s where s.id = _id for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_s.client_id) then raise exception 'GP:not_allowed'; end if;
  delete from public.client_systems where id = _id;
  perform private.log_audit(_s.agency_id, 'system.disconnected', 'client', _s.client_id::text, jsonb_build_object('provider', _s.provider));
end $$;

-- The worker's doors (service role only) ----------------------------------------------------------
-- The one asked for, or without an id the one that has waited longest. `secret` is {"key","login"}.
create function public.worker_claim_system(_id uuid, _lease_seconds int)
returns table (id uuid, client_id uuid, provider text, address text, database text, secret text, token uuid)
language plpgsql security definer set search_path = '' as $$
declare _s uuid;
begin
  select s.id into _s from public.client_systems s
   where (s.lease_until is null or s.lease_until < now())
     and case when _id is null then s.next_read_at <= now() else s.id = _id end
   order by s.next_read_at
   limit 1 for update skip locked;
  if _s is null then return; end if;
  return query
  with claimed as (
    update public.client_systems s
       set lease_token = gen_random_uuid(), lease_until = now() + make_interval(secs => least(greatest(_lease_seconds, 10), 3600))
     where s.id = _s
    returning s.id, s.client_id, s.provider, s.address, s.database, s.secret_id, s.lease_token
  )
  select c.id, c.client_id, c.provider, c.address, c.database, d.decrypted_secret, c.lease_token
    from claimed c join vault.decrypted_secrets d on d.id = c.secret_id;
end $$;

-- Records a read. False, and nothing kept, when the row went, was connected again or was claimed by
-- another reader meanwhile.
create function public.worker_finish_system(_id uuid, _token uuid, _figures jsonb, _error text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare _s public.client_systems; _attention boolean; _final boolean; _code text := _error;
begin
  if (_figures is null) = (_error is null) then raise exception 'GP:invalid_input'; end if;
  select * into _s from public.client_systems s where s.id = _id and s.lease_token = _token for update;
  if not found then return false; end if;
  if _figures is not null then
    update public.client_systems
       set status = 'connected', error_code = null, failing_since = null, figures = _figures, figures_at = now(),
           next_read_at = now() + interval '1 day', lease_until = null, lease_token = null
     where id = _id;
    return true;
  end if;
  -- These need a person. The others may pass by themselves.
  _final := _error in ('key_refused', 'key_expired', 'access_missing', 'plan_excluded', 'blocked_address');
  if _error = 'key_refused' and _s.key_expires_on <= current_date then _code := 'key_expired'; end if;
  _attention := _final or _s.figures is null or _s.failing_since < now() - interval '3 days';
  update public.client_systems
     set status = case when _attention then 'attention' else 'connected' end,
         error_code = _code, failing_since = coalesce(failing_since, now()),
         next_read_at = case when _final then null when _attention then now() + interval '1 hour' else now() + interval '10 minutes' end,
         lease_until = null, lease_token = null
   where id = _id;
  if _attention and _s.status = 'connected' then
    perform private.log_audit(_s.agency_id, 'system.attention', 'client', _s.client_id::text,
      jsonb_build_object('provider', _s.provider, 'reason', _code));
    if _s.connected_by is not null then
      perform private.notify_work(_s.connected_by, _s.agency_id, _s.client_id, null, 'system_attention', interval '0');
    end if;
  end if;
  return true;
end $$;

-- Tells whoever connected it that a key is about to expire, 14 and 3 days before. Returns how many.
create function public.worker_system_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare _s record; _n int := 0;
begin
  for _s in
    select s.id, s.agency_id, s.client_id, s.connected_by, case when s.key_expires_on - current_date <= 3 then 3 else 14 end as days
      from public.client_systems s
     where s.key_expires_on between current_date and current_date + 14
       and s.status <> 'attention'
       and (s.last_reminder is null or s.last_reminder > case when s.key_expires_on - current_date <= 3 then 3 else 14 end)
     order by s.connected_by, s.id
     for update skip locked
  loop
    update public.client_systems set last_reminder = _s.days where id = _s.id;
    if _s.connected_by is not null then
      perform private.notify_work(_s.connected_by, _s.agency_id, _s.client_id, null, 'system_key_expiring', interval '0');
      _n := _n + 1;
    end if;
  end loop;
  return _n;
end $$;

-- As in 20261228000100_delete_project.sql, with the connected systems among the accounts that go too.
create or replace function public.project_contents(_client uuid)
returns table (reports int, posts int, approvals int, files int, contacts int, accounts int, busy boolean)
language plpgsql stable security definer set search_path = '' as $$
declare _agency uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if not found or not public.can_access_client(_client) then raise exception 'GP:not_found'; end if;
  if not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  return query select
    (select count(*)::int from public.runs r where r.client_id = _client and r.result is not null),
    (select count(*)::int from public.posts p where p.client_id = _client),
    (select count(*)::int from public.approval_items i where i.client_id = _client and i.decision is not null),
    (select count(*)::int from public.client_documents d where d.client_id = _client)
      + (select count(*)::int from public.client_data_files f where f.client_id = _client)
      + (select count(*)::int from public.work_files w where w.client_id = _client and w.removed_at is null),
    (select count(*)::int from public.client_contacts k where k.client_id = _client),
    (select count(*)::int from public.client_accounts a where a.client_id = _client)
      + (select count(*)::int from public.client_systems s where s.client_id = _client),
    private.project_is_busy(_client);
end $$;

-- Grants ---------------------------------------------------------------------------------------
revoke execute on function
  public.connect_client_system(uuid, text, text, text, text, text, date),
  public.request_system_refresh(uuid),
  public.disconnect_client_system(uuid)
from public, anon;
grant execute on function
  public.connect_client_system(uuid, text, text, text, text, text, date),
  public.request_system_refresh(uuid),
  public.disconnect_client_system(uuid)
to authenticated;
revoke execute on function
  public.worker_claim_system(uuid, int),
  public.worker_finish_system(uuid, uuid, jsonb, text),
  public.worker_system_reminders()
from public, anon, authenticated;
grant execute on function
  public.worker_claim_system(uuid, int),
  public.worker_finish_system(uuid, uuid, jsonb, text),
  public.worker_system_reminders()
to service_role;
