-- Milestone 1 review fixes. Earlier migrations are left untouched; every change here replaces a
-- function in place (`create or replace` keeps the existing ACL) and restates its grants.

-- F8: sequences ---------------------------------------------------------------
-- audit_events_id_seq was created before the default-privilege migration, so it still carried the
-- platform's default grants. Nothing in the API needs direct sequence access.
revoke all on all sequences in schema public from anon, authenticated;

-- F10b: handle_new_user ---------------------------------------------------------
-- Long OAuth display names must not fail sign-up (profiles.full_name is capped at 120), and the UI
-- language chosen at sign-up is stored even when email confirmation delays the first session.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  _locale text := new.raw_user_meta_data ->> 'locale';
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(new.raw_user_meta_data ->> 'full_name', 120));
  insert into public.user_preferences (user_id, locale)
  values (new.id, case when _locale in ('en', 'ar') then _locale else 'en' end);
  return new;
end $$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- F6: invite_member -------------------------------------------------------------
-- Only owners manage admin invitations: a non-owner re-invite must not revoke a live admin
-- invitation for the same email. Expired admin invitations are dead and may be replaced.
create or replace function public.invite_member(_agency uuid, _email text, _role text)
returns table (invitation_id uuid, token uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  _uid uuid := auth.uid();
  _norm text := lower(btrim(_email));
  _is_owner boolean;
  _inv uuid;
  _tok uuid;
begin
  if _uid is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  _is_owner := public.agency_role(_agency) = 'owner';
  if _role is null or _role not in ('admin', 'strategist', 'viewer') then
    raise exception 'GP:invalid_input';
  end if;
  if _role = 'admin' and not _is_owner then
    raise exception 'GP:not_allowed';
  end if;
  if _norm is null or char_length(_norm) > 254 or _norm !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'GP:invalid_input';
  end if;
  if exists (
    select 1 from public.agency_members m
    join auth.users u on u.id = m.user_id
    where m.agency_id = _agency and lower(btrim(u.email)) = _norm
  ) then
    raise exception 'GP:already_member';
  end if;
  if not _is_owner and exists (
    select 1 from public.invitations i
    where i.agency_id = _agency and i.email = _norm and i.role = 'admin'
      and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  ) then
    raise exception 'GP:not_allowed';
  end if;
  update public.invitations i set revoked_at = now()
  where i.agency_id = _agency and i.email = _norm and i.accepted_at is null and i.revoked_at is null;
  insert into public.invitations (agency_id, email, role, created_by)
  values (_agency, _norm, _role, _uid)
  returning id, token into _inv, _tok;
  perform private.log_audit(_agency, 'invitation.created', 'invitation', _inv::text,
    jsonb_build_object('email', _norm, 'role', _role));
  invitation_id := _inv;
  token := _tok;
  return next;
end $$;
revoke execute on function public.invite_member(uuid, text, text) from public, anon;
grant execute on function public.invite_member(uuid, text, text) to authenticated;

-- F6: revoke_invitation -----------------------------------------------------------
create or replace function public.revoke_invitation(_invitation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _inv public.invitations;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select * into _inv from public.invitations where id = _invitation for update;
  if not found or not public.is_agency_manager(_inv.agency_id) then
    raise exception 'GP:not_allowed';
  end if;
  if _inv.role = 'admin' and public.agency_role(_inv.agency_id) <> 'owner' then
    raise exception 'GP:not_allowed';
  end if;
  if _inv.accepted_at is not null or _inv.revoked_at is not null then
    raise exception 'GP:invitation_invalid';
  end if;
  update public.invitations set revoked_at = now() where id = _invitation;
  perform private.log_audit(_inv.agency_id, 'invitation.revoked', 'invitation', _invitation::text);
end $$;
revoke execute on function public.revoke_invitation(uuid) from public, anon;
grant execute on function public.revoke_invitation(uuid) to authenticated;

-- F7 + F10a: accept_invitation -------------------------------------------------------
-- Re-accepting an already used token only works while the caller is still a member, so a removed
-- member cannot replay the link to rejoin. The audit row records the role the member ends up with
-- (an existing admin accepting a viewer invitation stays admin).
create or replace function public.accept_invitation(_token uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
  _email text;
  _confirmed timestamptz;
  _inv public.invitations;
  _role text;
begin
  if _uid is null then raise exception 'GP:not_authenticated'; end if;
  select lower(btrim(u.email)), u.email_confirmed_at into _email, _confirmed
  from auth.users u where u.id = _uid;
  if _confirmed is null then raise exception 'GP:email_unconfirmed'; end if;

  select * into _inv from public.invitations where token = _token for update;
  if not found then raise exception 'GP:invitation_invalid'; end if;
  if _email is distinct from _inv.email then raise exception 'GP:invitation_email_mismatch'; end if;

  if _inv.accepted_at is not null then
    if _inv.accepted_by = _uid and public.is_agency_member(_inv.agency_id) then
      insert into public.user_preferences (user_id, last_agency_id) values (_uid, _inv.agency_id)
      on conflict (user_id) do update set last_agency_id = excluded.last_agency_id;
      return _inv.agency_id;
    end if;
    raise exception 'GP:invitation_invalid';
  end if;
  if _inv.revoked_at is not null or _inv.expires_at <= now() then
    raise exception 'GP:invitation_invalid';
  end if;

  update public.invitations set accepted_at = now(), accepted_by = _uid where id = _inv.id;
  insert into public.agency_members (agency_id, user_id, role)
  values (_inv.agency_id, _uid, _inv.role)
  on conflict (agency_id, user_id) do nothing;
  select m.role into _role from public.agency_members m
  where m.agency_id = _inv.agency_id and m.user_id = _uid;
  insert into public.user_preferences (user_id, last_agency_id) values (_uid, _inv.agency_id)
  on conflict (user_id) do update set last_agency_id = excluded.last_agency_id;
  perform private.log_audit(_inv.agency_id, 'invitation.accepted', 'invitation', _inv.id::text,
    jsonb_build_object('role', _role));
  return _inv.agency_id;
end $$;
revoke execute on function public.accept_invitation(uuid) from public, anon;
grant execute on function public.accept_invitation(uuid) to authenticated;
