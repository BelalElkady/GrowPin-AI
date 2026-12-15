-- Account check, part 1: an agency connects a client's Instagram or Facebook account through Meta's
-- sign-in. The long-lived token goes into Supabase Vault and only the worker (service role) reads it
-- back; no signed-in user can read a token in any column or function result. One connected account per
-- client per platform. The website never writes these tables: every change is an RPC below.

-- Tables ---------------------------------------------------------------------------
create table public.client_accounts (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  platform text not null check (platform in ('instagram', 'facebook')),
  external_id text not null,
  handle text not null,
  display_name text,
  meta_user_id text not null,
  status text not null default 'connected' check (status in ('connected', 'expired')),
  secret_id uuid not null,
  token_expires_at timestamptz,
  token_refreshed_at timestamptz not null default now(),
  connected_by uuid references auth.users on delete set null,
  connected_at timestamptz not null default now(),
  unique (client_id, platform)
);
create index client_accounts_agency_idx on public.client_accounts (agency_id);
create index client_accounts_meta_user_idx on public.client_accounts (meta_user_id);

alter table public.client_accounts enable row level security;
create policy client_accounts_select on public.client_accounts for select to authenticated
  using (public.can_access_client(client_id));
-- Explicit columns: the secret id, Meta's user id and the refresh time are not for browsers.
revoke all on public.client_accounts from anon, authenticated;
grant select (id, client_id, platform, handle, display_name, status, token_expires_at, connected_at, connected_by)
  on public.client_accounts to authenticated;

-- A Facebook sign-in that found several Pages waits here (10 minutes) until the person picks one.
-- The page tokens sit in one Vault secret, {"<pageId>":"<token>"}; `pages` holds only [{id,name}].
create table private.account_choices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  meta_user_id text not null,
  pages jsonb not null,
  secret_id uuid not null,
  expires_at timestamptz not null
);
create index account_choices_client_idx on private.account_choices (client_id);
create index account_choices_user_idx on private.account_choices (user_id);
create index account_choices_meta_user_idx on private.account_choices (meta_user_id);
alter table private.account_choices enable row level security;
revoke all on private.account_choices from public, anon, authenticated;

-- Meta's data deletion callback: the request is kept, and the worker verifies and acts on it.
create table private.meta_deletions (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  signed_request text not null check (length(signed_request) <= 4096),
  status text not null default 'pending' check (status in ('pending', 'done', 'invalid')),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
alter table private.meta_deletions enable row level security;
revoke all on private.meta_deletions from public, anon, authenticated;

-- A row never outlives its secret ----------------------------------------------------
-- Covers every way a row can go: disconnecting, connecting again, deleting the client, the agency or
-- the user, expiry and Meta's deletion callback.
create function private.delete_vault_secret() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where id = old.secret_id;
  return old;
end $$;
revoke execute on function private.delete_vault_secret() from public, anon, authenticated;

create trigger client_accounts_secret after delete on public.client_accounts
  for each row execute function private.delete_vault_secret();
create trigger account_choices_secret after delete on private.account_choices
  for each row execute function private.delete_vault_secret();

-- Connecting ----------------------------------------------------------------------------
-- The one place that stores an account: replaces any account of the same platform (its trigger removes
-- the old secret), puts the token in Vault and audits. Callers check who may do it.
create function private.store_client_account(
  _client uuid, _platform text, _external_id text, _handle text, _display_name text,
  _meta_user_id text, _token text, _expires_at timestamptz
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _secret uuid; _id uuid;
begin
  select c.agency_id into _agency from public.clients c where c.id = _client;
  delete from public.client_accounts where client_id = _client and platform = _platform;
  _secret := vault.create_secret(_token, 'client_account:' || gen_random_uuid());
  insert into public.client_accounts (agency_id, client_id, platform, external_id, handle, display_name,
                                      meta_user_id, secret_id, token_expires_at, connected_by)
  values (_agency, _client, _platform, _external_id, _handle, _display_name,
          _meta_user_id, _secret, _expires_at, auth.uid())
  returning id into _id;
  perform private.log_audit(_agency, 'account.connected', 'client', _client::text,
    jsonb_build_object('platform', _platform, 'handle', _handle));
  return _id;
end $$;
revoke execute on function private.store_client_account(uuid, text, text, text, text, text, text, timestamptz)
  from public, anon, authenticated;

create function public.connect_client_account(
  _client uuid, _platform text, _external_id text, _handle text, _display_name text,
  _meta_user_id text, _token text, _expires_at timestamptz
) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _platform is null or _platform not in ('instagram', 'facebook')
     or _external_id is null or btrim(_external_id) = '' or char_length(_external_id) > 200
     or _handle is null or btrim(_handle) = '' or char_length(_handle) > 200
     or (_display_name is not null and char_length(_display_name) > 200)
     or _meta_user_id is null or btrim(_meta_user_id) = '' or char_length(_meta_user_id) > 200
     or _token is null or btrim(_token) = '' or char_length(_token) > 4096 then
    raise exception 'GP:invalid_input';
  end if;
  return private.store_client_account(_client, _platform, _external_id, _handle, _display_name,
                                      _meta_user_id, _token, _expires_at);
end $$;

create function public.disconnect_client_account(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _a record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select a.id, a.agency_id, a.client_id, a.platform, a.handle into _a from public.client_accounts a where a.id = _id for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_a.client_id) then raise exception 'GP:not_allowed'; end if;
  delete from public.client_accounts where id = _id;
  perform private.log_audit(_a.agency_id, 'account.disconnected', 'client', _a.client_id::text,
    jsonb_build_object('platform', _a.platform, 'handle', _a.handle));
end $$;

-- Choosing a Facebook Page ----------------------------------------------------------------
-- _pages is [{id, name, token}], 2 to 50 of them. The tokens go to Vault; the choice keeps ids and names.
create function public.stage_page_choice(_client uuid, _meta_user_id text, _pages jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _secret uuid; _id uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _meta_user_id is null or btrim(_meta_user_id) = '' or char_length(_meta_user_id) > 200
     or _pages is null or jsonb_typeof(_pages) <> 'array'
     or jsonb_array_length(_pages) not between 2 and 50
     or exists (
       select 1 from jsonb_array_elements(_pages) p
        where jsonb_typeof(p) is distinct from 'object'
           or jsonb_typeof(p -> 'id') is distinct from 'string' or btrim(p ->> 'id') = '' or char_length(p ->> 'id') > 200
           or jsonb_typeof(p -> 'name') is distinct from 'string' or char_length(p ->> 'name') > 200
           or jsonb_typeof(p -> 'token') is distinct from 'string' or btrim(p ->> 'token') = '' or char_length(p ->> 'token') > 4096)
     or (select count(distinct p ->> 'id') from jsonb_array_elements(_pages) p) <> jsonb_array_length(_pages) then
    raise exception 'GP:invalid_input';
  end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  -- Expired choices and this person's earlier choice for the client are cleared first.
  delete from private.account_choices
   where expires_at <= now() or (user_id = auth.uid() and client_id = _client);
  _secret := vault.create_secret(
    (select jsonb_object_agg(p ->> 'id', p ->> 'token') from jsonb_array_elements(_pages) p)::text,
    'account_choice:' || gen_random_uuid());
  insert into private.account_choices (user_id, agency_id, client_id, meta_user_id, pages, secret_id, expires_at)
  values (auth.uid(), _agency, _client, _meta_user_id,
          (select jsonb_agg(jsonb_build_object('id', p ->> 'id', 'name', p ->> 'name')) from jsonb_array_elements(_pages) p),
          _secret, now() + interval '10 minutes')
  returning id into _id;
  return _id;
end $$;

create function public.page_choice(_id uuid) returns table (client_id uuid, pages jsonb)
language sql stable security definer set search_path = '' as $$
  select c.client_id, c.pages from private.account_choices c
   where c.id = _id and c.user_id = auth.uid() and c.expires_at > now()
$$;

create function public.choose_page(_id uuid, _page_id text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _c record; _name text; _token text; _account uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.id, c.client_id, c.meta_user_id, c.pages, c.secret_id into _c from private.account_choices c
   where c.id = _id and c.user_id = auth.uid() and c.expires_at > now() for update;
  if not found then raise exception 'GP:invalid_input'; end if;
  if not public.can_edit_client(_c.client_id) then raise exception 'GP:not_allowed'; end if;
  select p ->> 'name' into _name from jsonb_array_elements(_c.pages) p where p ->> 'id' = _page_id;
  select (d.decrypted_secret::jsonb) ->> _page_id into _token from vault.decrypted_secrets d where d.id = _c.secret_id;
  if _name is null or _token is null then raise exception 'GP:invalid_input'; end if;
  _account := private.store_client_account(_c.client_id, 'facebook', _page_id, _name, _name, _c.meta_user_id, _token, null);
  delete from private.account_choices where id = _id;
  return _account;
end $$;

-- Meta's data deletion callback (a visitor's request, verified later by the worker) ------------------
create function public.request_meta_deletion(_signed_request text) returns text
language plpgsql security definer set search_path = '' as $$
declare _code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
begin
  if _signed_request is null or _signed_request = '' or char_length(_signed_request) > 4096 then
    raise exception 'GP:invalid_input';
  end if;
  insert into private.meta_deletions (code, signed_request) values (_code, _signed_request);
  return _code;
end $$;

create function public.meta_deletion_status(_code text) returns text
language sql stable security definer set search_path = '' as $$
  select d.status from private.meta_deletions d where d.code = _code
$$;

-- The worker's doors (service role only) -------------------------------------------------------
create function public.worker_account_token(_client uuid, _platform text)
returns table (account_id uuid, external_id text, handle text, status text, token text)
language sql stable security definer set search_path = '' as $$
  select a.id, a.external_id, a.handle, a.status, d.decrypted_secret
    from public.client_accounts a
    join vault.decrypted_secrets d on d.id = a.secret_id
   where a.client_id = _client and a.platform = _platform
$$;

create function public.worker_mark_account_expired(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _a record;
begin
  update public.client_accounts a set status = 'expired'
   where a.id = _id and a.status = 'connected'
  returning a.agency_id, a.client_id, a.platform, a.handle into _a;
  if found then
    perform private.log_audit(_a.agency_id, 'account.expired', 'client', _a.client_id::text,
      jsonb_build_object('platform', _a.platform, 'handle', _a.handle));
  end if;
end $$;

create function public.worker_accounts_to_refresh() returns table (account_id uuid, token text)
language sql stable security definer set search_path = '' as $$
  select a.id, d.decrypted_secret
    from public.client_accounts a
    join vault.decrypted_secrets d on d.id = a.secret_id
   where a.platform = 'instagram' and a.status = 'connected'
     and a.token_expires_at < now() + interval '10 days'
     and a.token_refreshed_at < now() - interval '24 hours'
   order by a.token_expires_at
$$;

create function public.worker_update_account_token(_id uuid, _token text, _expires_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare _secret uuid;
begin
  if _token is null or btrim(_token) = '' or char_length(_token) > 4096 then raise exception 'GP:invalid_input'; end if;
  select a.secret_id into _secret from public.client_accounts a where a.id = _id for update;
  if not found then raise exception 'GP:not_found'; end if;
  perform vault.update_secret(_secret, _token);
  update public.client_accounts
     set token_expires_at = _expires_at, token_refreshed_at = now(), status = 'connected'
   where id = _id;
end $$;

create function public.worker_claim_meta_deletions(_limit int) returns table (id uuid, signed_request text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.signed_request from private.meta_deletions d
   where d.status = 'pending'
   order by d.created_at, d.id
   limit least(greatest(coalesce(_limit, 10), 1), 100)
$$;

-- A null user means the worker could not verify the request. Otherwise the user's accounts and waiting
-- choices go (their secrets with them) and the number of accounts removed is returned.
create function public.worker_finish_meta_deletion(_id uuid, _meta_user_id text) returns int
language plpgsql security definer set search_path = '' as $$
declare _n int := 0;
begin
  if _meta_user_id is null or btrim(_meta_user_id) = '' then
    update private.meta_deletions set status = 'invalid', finished_at = now() where id = _id and status = 'pending';
    return 0;
  end if;
  with gone as (delete from public.client_accounts where meta_user_id = _meta_user_id returning 1)
  select count(*)::int into _n from gone;
  delete from private.account_choices where meta_user_id = _meta_user_id;
  update private.meta_deletions set status = 'done', finished_at = now() where id = _id and status = 'pending';
  return _n;
end $$;

-- Grants ---------------------------------------------------------------------------------------
revoke execute on function
  public.connect_client_account(uuid, text, text, text, text, text, text, timestamptz),
  public.disconnect_client_account(uuid),
  public.stage_page_choice(uuid, text, jsonb),
  public.page_choice(uuid),
  public.choose_page(uuid, text)
from public, anon;
grant execute on function
  public.connect_client_account(uuid, text, text, text, text, text, text, timestamptz),
  public.disconnect_client_account(uuid),
  public.stage_page_choice(uuid, text, jsonb),
  public.page_choice(uuid),
  public.choose_page(uuid, text)
to authenticated;

-- Meta calls the deletion callback with no session, so visitors may file and look up a request.
revoke execute on function public.request_meta_deletion(text), public.meta_deletion_status(text) from public;
grant execute on function public.request_meta_deletion(text), public.meta_deletion_status(text) to anon, authenticated;

revoke execute on function
  public.worker_account_token(uuid, text),
  public.worker_mark_account_expired(uuid),
  public.worker_accounts_to_refresh(),
  public.worker_update_account_token(uuid, text, timestamptz),
  public.worker_claim_meta_deletions(int),
  public.worker_finish_meta_deletion(uuid, text)
from public, anon, authenticated;
grant execute on function
  public.worker_account_token(uuid, text),
  public.worker_mark_account_expired(uuid),
  public.worker_accounts_to_refresh(),
  public.worker_update_account_token(uuid, text, timestamptz),
  public.worker_claim_meta_deletions(int),
  public.worker_finish_meta_deletion(uuid, text)
to service_role;
