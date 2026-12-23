-- One Facebook sign-in connects a Page and the Instagram account linked to it. Meta allows an app to use
-- Facebook Login or Instagram Login, not both, so Instagram Login is gone. Instagram is read with the
-- Page's token, which has no expiry date.
--
-- Kept for the website and worker of before, which run until the deploy ends: connect_client_account,
-- worker_accounts_to_refresh and worker_update_account_token. Nothing calls them after it.

-- A page is {id, name, token, instagram?}, and instagram is null or {id, username, name?}.
create function private.valid_meta_page(_p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(_p) = 'object'
    and jsonb_typeof(_p -> 'id') = 'string' and btrim(_p ->> 'id') <> '' and char_length(_p ->> 'id') <= 200
    and jsonb_typeof(_p -> 'name') = 'string' and char_length(_p ->> 'name') <= 200
    and jsonb_typeof(_p -> 'token') = 'string' and btrim(_p ->> 'token') <> '' and char_length(_p ->> 'token') <= 4096
    and (coalesce(jsonb_typeof(_p -> 'instagram'), 'null') = 'null' or (
      jsonb_typeof(_p -> 'instagram') = 'object'
      and jsonb_typeof(_p #> '{instagram,id}') = 'string' and btrim(_p #>> '{instagram,id}') <> '' and char_length(_p #>> '{instagram,id}') <= 200
      and jsonb_typeof(_p #> '{instagram,username}') = 'string' and btrim(_p #>> '{instagram,username}') <> '' and char_length(_p #>> '{instagram,username}') <= 200
      and coalesce(jsonb_typeof(_p #> '{instagram,name}'), 'null') in ('null', 'string') and char_length(coalesce(_p #>> '{instagram,name}', '')) <= 200)),
    false)
$$;
revoke execute on function private.valid_meta_page(jsonb) from public, anon, authenticated;

-- Stores the Page and its Instagram account. The two always belong together: a Page with no Instagram
-- account takes away the one connected before, which belonged to another Page.
create function private.store_client_page(_client uuid, _meta_user_id text, _page jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _account uuid; _old record; _ig jsonb := nullif(_page -> 'instagram', 'null'::jsonb);
begin
  _account := private.store_client_account(_client, 'facebook', _page ->> 'id', _page ->> 'name', _page ->> 'name',
                                           _meta_user_id, _page ->> 'token', null);
  if _ig is not null then
    perform private.store_client_account(_client, 'instagram', _ig ->> 'id', _ig ->> 'username', _ig ->> 'name',
                                         _meta_user_id, _page ->> 'token', null);
  else
    delete from public.client_accounts where client_id = _client and platform = 'instagram'
    returning agency_id, handle into _old;
    if found then
      perform private.log_audit(_old.agency_id, 'account.disconnected', 'client', _client::text,
        jsonb_build_object('platform', 'instagram', 'handle', _old.handle));
    end if;
  end if;
  return _account;
end $$;
revoke execute on function private.store_client_page(uuid, text, jsonb) from public, anon, authenticated;

-- For a person who manages one Page.
create function public.connect_client_page(_client uuid, _meta_user_id text, _page jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _meta_user_id is null or btrim(_meta_user_id) = '' or char_length(_meta_user_id) > 200
     or not private.valid_meta_page(_page) or btrim(_page ->> 'name') = '' then
    raise exception 'GP:invalid_input';
  end if;
  return private.store_client_page(_client, _meta_user_id, _page);
end $$;
revoke execute on function public.connect_client_page(uuid, text, jsonb) from public, anon;
grant execute on function public.connect_client_page(uuid, text, jsonb) to authenticated;

-- As before, but a waiting Page also keeps its Instagram account (never a token).
create or replace function public.stage_page_choice(_client uuid, _meta_user_id text, _pages jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _secret uuid; _id uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _meta_user_id is null or btrim(_meta_user_id) = '' or char_length(_meta_user_id) > 200
     or _pages is null or jsonb_typeof(_pages) <> 'array'
     or jsonb_array_length(_pages) not between 2 and 50
     or exists (select 1 from jsonb_array_elements(_pages) p where not private.valid_meta_page(p))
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
          (select jsonb_agg(jsonb_build_object('id', p ->> 'id', 'name', p ->> 'name')
                            || case when jsonb_typeof(p -> 'instagram') = 'object' then jsonb_build_object('instagram', jsonb_build_object(
                                 'id', p #>> '{instagram,id}', 'username', p #>> '{instagram,username}', 'name', p #>> '{instagram,name}'))
                               else '{}'::jsonb end)
             from jsonb_array_elements(_pages) p),
          _secret, now() + interval '10 minutes')
  returning id into _id;
  return _id;
end $$;

create or replace function public.choose_page(_id uuid, _page_id text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _c record; _page jsonb; _token text; _account uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.id, c.client_id, c.meta_user_id, c.pages, c.secret_id into _c from private.account_choices c
   where c.id = _id and c.user_id = auth.uid() and c.expires_at > now() for update;
  if not found then raise exception 'GP:invalid_input'; end if;
  if not public.can_edit_client(_c.client_id) then raise exception 'GP:not_allowed'; end if;
  select p into _page from jsonb_array_elements(_c.pages) p where p ->> 'id' = _page_id;
  select (d.decrypted_secret::jsonb) ->> _page_id into _token from vault.decrypted_secrets d where d.id = _c.secret_id;
  if _page is null or _token is null then raise exception 'GP:invalid_input'; end if;
  _account := private.store_client_page(_c.client_id, _c.meta_user_id, _page || jsonb_build_object('token', _token));
  delete from private.account_choices where id = _id;
  return _account;
end $$;

-- An Instagram Login token does not work where Instagram is read from now on: those accounts (the only
-- ones whose token has an expiry date) ask to be connected again.
update public.client_accounts set status = 'expired'
 where platform = 'instagram' and token_expires_at is not null and status = 'connected';
