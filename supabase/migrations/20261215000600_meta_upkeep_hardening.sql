-- Meta upkeep hardening: two worker doors of 20261215000200_client_accounts.sql tighten up.
-- Both are redefined in place (create or replace keeps the grants: service role only).

-- A refresh can never clear an expiry: Instagram answers every refresh with one, so a null is a bug in the caller.
create or replace function public.worker_update_account_token(_id uuid, _token text, _expires_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare _secret uuid;
begin
  if _token is null or btrim(_token) = '' or char_length(_token) > 4096 or _expires_at is null then
    raise exception 'GP:invalid_input';
  end if;
  select a.secret_id into _secret from public.client_accounts a where a.id = _id for update;
  if not found then raise exception 'GP:not_found'; end if;
  perform vault.update_secret(_secret, _token);
  update public.client_accounts
     set token_expires_at = _expires_at, token_refreshed_at = now(), status = 'connected'
   where id = _id;
end $$;

-- The request row is locked and must still be pending: a second worker (or a retry) that finishes the same
-- request again does nothing and returns 0, so it can never delete accounts connected since.
create or replace function public.worker_finish_meta_deletion(_id uuid, _meta_user_id text) returns int
language plpgsql security definer set search_path = '' as $$
declare _n int := 0; _status text;
begin
  select d.status into _status from private.meta_deletions d where d.id = _id for update;
  if not found or _status <> 'pending' then return 0; end if;
  if _meta_user_id is null or btrim(_meta_user_id) = '' then
    update private.meta_deletions set status = 'invalid', finished_at = now() where id = _id;
    return 0;
  end if;
  with gone as (delete from public.client_accounts where meta_user_id = _meta_user_id returning 1)
  select count(*)::int into _n from gone;
  delete from private.account_choices where meta_user_id = _meta_user_id;
  update private.meta_deletions set status = 'done', finished_at = now() where id = _id;
  return _n;
end $$;
