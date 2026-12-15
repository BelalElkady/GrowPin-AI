-- Fixes from the final review of the account check.

-- A Meta deletion leaves a trace. worker_finish_meta_deletion is the body of 20261215000600_meta_upkeep_hardening.sql
-- (create or replace keeps the grants: service role only), now auditing each account it removes the way a normal
-- disconnect does, so an agency that sees an account vanish can find out why.
create or replace function public.worker_finish_meta_deletion(_id uuid, _meta_user_id text) returns int
language plpgsql security definer set search_path = '' as $$
declare _n int := 0; _status text; _a record;
begin
  select d.status into _status from private.meta_deletions d where d.id = _id for update;
  if not found or _status <> 'pending' then return 0; end if;
  if _meta_user_id is null or btrim(_meta_user_id) = '' then
    update private.meta_deletions set status = 'invalid', finished_at = now() where id = _id;
    return 0;
  end if;
  for _a in
    delete from public.client_accounts where meta_user_id = _meta_user_id
    returning agency_id, client_id, platform, handle
  loop
    _n := _n + 1;
    perform private.log_audit(_a.agency_id, 'account.disconnected', 'client', _a.client_id::text,
      jsonb_build_object('platform', _a.platform, 'handle', _a.handle, 'reason', 'meta_deletion'));
  end loop;
  delete from private.account_choices where meta_user_id = _meta_user_id;
  update private.meta_deletions set status = 'done', finished_at = now() where id = _id;
  return _n;
end $$;

-- Page choices nobody finished are cleared on a schedule, not only when the next one is staged: they hold
-- Page tokens that never expire, for up to 50 Pages most of which are not the client's. The delete trigger
-- on the table removes each Vault secret. Returns how many it cleared. Service role only.
create function public.worker_clear_expired_choices() returns int
language plpgsql security definer set search_path = '' as $$
declare _n int;
begin
  with gone as (delete from private.account_choices where expires_at <= now() returning 1)
  select count(*)::int into _n from gone;
  return _n;
end $$;

revoke execute on function public.worker_clear_expired_choices() from public, anon, authenticated;
grant execute on function public.worker_clear_expired_choices() to service_role;
