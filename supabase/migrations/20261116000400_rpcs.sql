-- Mutation RPCs and audit log. Every cross-permission write goes through a security definer
-- function here; clients have no insert policies on the underlying tables.
--
-- Known limit: denied attempts are not audited, because the raised exception rolls back the
-- transaction (including any audit insert). Revisited in milestone 7.

-- Column-level UPDATE grants ----------------------------------------------
-- Table-wide UPDATE let editors forge created_by / created_at. Only these columns are writable.
revoke update on public.clients, public.profiles, public.user_preferences from authenticated;
grant update (name, website) on public.clients to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant update (locale, theme, last_agency_id) on public.user_preferences to authenticated;

-- Direct UPDATE on website is granted, so the http(s) rule must live in the table, not only in create_client.
alter table public.clients add constraint clients_website_http check (website is null or website ~* '^https?://');

-- Private schema (not exposed to the API) --------------------------------
create schema private;
revoke usage on schema private from public, anon, authenticated;

create function private.log_audit(
  _agency uuid, _action text, _target_type text, _target_id text, _metadata jsonb default '{}'
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_events (agency_id, actor_id, action, target_type, target_id, metadata)
  values (_agency, auth.uid(), _action, _target_type, _target_id, coalesce(_metadata, '{}'::jsonb));
end $$;
revoke execute on function private.log_audit(uuid, text, text, text, jsonb) from public, anon, authenticated;

-- create_agency -------------------------------------------------------------
create function public.create_agency(_name text, _country text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
  _id uuid;
begin
  if _uid is null then raise exception 'GP:not_authenticated'; end if;
  insert into public.agencies (name, country, created_by) values (btrim(_name), _country, _uid)
  returning id into _id;
  insert into public.agency_members (agency_id, user_id, role) values (_id, _uid, 'owner');
  insert into public.user_preferences (user_id, last_agency_id) values (_uid, _id)
  on conflict (user_id) do update set last_agency_id = excluded.last_agency_id;
  perform private.log_audit(_id, 'agency.created', 'agency', _id::text);
  return _id;
end $$;

-- update_agency -------------------------------------------------------------
create function public.update_agency(_agency uuid, _name text, _country text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  update public.agencies set name = btrim(_name), country = _country where id = _agency;
  perform private.log_audit(_agency, 'agency.updated', 'agency', _agency::text);
end $$;

-- invite_member -------------------------------------------------------------
create function public.invite_member(_agency uuid, _email text, _role text)
returns table (invitation_id uuid, token uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  _uid uuid := auth.uid();
  _norm text := lower(btrim(_email));
  _inv uuid;
  _tok uuid;
begin
  if _uid is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  if _role is null or _role not in ('admin', 'strategist', 'viewer') then
    raise exception 'GP:invalid_input';
  end if;
  if _role = 'admin' and public.agency_role(_agency) <> 'owner' then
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

-- revoke_invitation -----------------------------------------------------------
create function public.revoke_invitation(_invitation uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _inv public.invitations;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select * into _inv from public.invitations where id = _invitation for update;
  if not found or not public.is_agency_manager(_inv.agency_id) then
    raise exception 'GP:not_allowed';
  end if;
  if _inv.accepted_at is not null or _inv.revoked_at is not null then
    raise exception 'GP:invitation_invalid';
  end if;
  update public.invitations set revoked_at = now() where id = _invitation;
  perform private.log_audit(_inv.agency_id, 'invitation.revoked', 'invitation', _invitation::text);
end $$;

-- invitation_preview (callable by anon; knowledge of the token is the credential) ------
create function public.invitation_preview(_token uuid) returns table (agency_name text, role text, status text)
language sql stable security definer set search_path = '' as $$
  select a.name, i.role,
    case
      when i.revoked_at is not null then 'revoked'
      when i.accepted_at is not null then 'used'
      when i.expires_at <= now() then 'expired'
      else 'valid'
    end
  from public.invitations i
  join public.agencies a on a.id = i.agency_id
  where i.token = _token
$$;

-- accept_invitation -----------------------------------------------------------
create function public.accept_invitation(_token uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
  _email text;
  _confirmed timestamptz;
  _inv public.invitations;
begin
  if _uid is null then raise exception 'GP:not_authenticated'; end if;
  select lower(btrim(u.email)), u.email_confirmed_at into _email, _confirmed
  from auth.users u where u.id = _uid;
  if _confirmed is null then raise exception 'GP:email_unconfirmed'; end if;

  select * into _inv from public.invitations where token = _token for update;
  if not found then raise exception 'GP:invitation_invalid'; end if;
  if _email is distinct from _inv.email then raise exception 'GP:invitation_email_mismatch'; end if;

  if _inv.accepted_at is not null then
    if _inv.accepted_by = _uid then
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
  insert into public.user_preferences (user_id, last_agency_id) values (_uid, _inv.agency_id)
  on conflict (user_id) do update set last_agency_id = excluded.last_agency_id;
  perform private.log_audit(_inv.agency_id, 'invitation.accepted', 'invitation', _inv.id::text,
    jsonb_build_object('role', _inv.role));
  return _inv.agency_id;
end $$;

-- change_member_role ----------------------------------------------------------
create function public.change_member_role(_agency uuid, _user uuid, _role text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _caller text;
  _current text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  _caller := public.agency_role(_agency);
  if _caller is null or _caller not in ('owner', 'admin') then raise exception 'GP:not_allowed'; end if;
  if _role is null or _role not in ('owner', 'admin', 'strategist', 'viewer') then
    raise exception 'GP:invalid_input';
  end if;
  -- Serialize owner changes so two concurrent demotions cannot orphan the agency.
  perform 1 from public.agency_members where agency_id = _agency and role = 'owner' for update;
  select m.role into _current from public.agency_members m where m.agency_id = _agency and m.user_id = _user;
  if _current is null then raise exception 'GP:invalid_input'; end if;
  if _caller = 'admin' and (_current not in ('strategist', 'viewer') or _role not in ('strategist', 'viewer')) then
    raise exception 'GP:not_allowed';
  end if;
  if _current = 'owner' and _role <> 'owner'
     and (select count(*) from public.agency_members where agency_id = _agency and role = 'owner') <= 1 then
    raise exception 'GP:last_owner';
  end if;
  update public.agency_members set role = _role where agency_id = _agency and user_id = _user;
  perform private.log_audit(_agency, 'member.role_changed', 'user', _user::text,
    jsonb_build_object('from', _current, 'to', _role));
end $$;

-- remove_member ---------------------------------------------------------------
create function public.remove_member(_agency uuid, _user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
  _caller text;
  _current text;
begin
  if _uid is null then raise exception 'GP:not_authenticated'; end if;
  _caller := public.agency_role(_agency);
  if _caller is null then raise exception 'GP:not_allowed'; end if;
  perform 1 from public.agency_members where agency_id = _agency and role = 'owner' for update;
  select m.role into _current from public.agency_members m where m.agency_id = _agency and m.user_id = _user;
  if _current is null then raise exception 'GP:invalid_input'; end if;
  if _user <> _uid then
    if _caller not in ('owner', 'admin') then raise exception 'GP:not_allowed'; end if;
    if _caller = 'admin' and _current not in ('strategist', 'viewer') then
      raise exception 'GP:not_allowed';
    end if;
  end if;
  if _current = 'owner'
     and (select count(*) from public.agency_members where agency_id = _agency and role = 'owner') <= 1 then
    raise exception 'GP:last_owner';
  end if;
  delete from public.client_members where agency_id = _agency and user_id = _user;
  delete from public.agency_members where agency_id = _agency and user_id = _user;
  update public.user_preferences set last_agency_id = null
  where user_id = _user and last_agency_id = _agency;
  perform private.log_audit(_agency, 'member.removed', 'user', _user::text,
    jsonb_build_object('role', _current));
end $$;

-- agency_team -----------------------------------------------------------------
create function public.agency_team(_agency uuid)
returns table (user_id uuid, email text, full_name text, role text, joined_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.is_agency_member(_agency) then raise exception 'GP:not_allowed'; end if;
  return query
    select m.user_id, u.email::text, p.full_name, m.role, m.joined_at
    from public.agency_members m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
    where m.agency_id = _agency
    order by m.joined_at, u.email;
end $$;

-- create_client ---------------------------------------------------------------
create function public.create_client(_agency uuid, _name text, _website text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
  _id uuid;
begin
  if _uid is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_write_in_agency(_agency) then raise exception 'GP:not_allowed'; end if;
  if _website is not null and _website !~* '^https?://' then raise exception 'GP:invalid_input'; end if;
  insert into public.clients (agency_id, name, website, created_by)
  values (_agency, btrim(_name), _website, _uid)
  returning id into _id;
  insert into public.client_members (client_id, user_id, agency_id) values (_id, _uid, _agency);
  perform private.log_audit(_agency, 'client.created', 'client', _id::text);
  return _id;
end $$;

-- set_client_members ----------------------------------------------------------
create function public.set_client_members(_client uuid, _user_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if _agency is null or not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  if _user_ids is null then raise exception 'GP:invalid_input'; end if;
  if exists (
    select 1 from unnest(_user_ids) as t(uid)
    where not exists (
      select 1 from public.agency_members m where m.agency_id = _agency and m.user_id = t.uid
    )
  ) then
    raise exception 'GP:invalid_input';
  end if;
  delete from public.client_members cm where cm.client_id = _client and cm.user_id <> all (_user_ids);
  insert into public.client_members (client_id, user_id, agency_id)
  select distinct _client, t.uid, _agency from unnest(_user_ids) as t(uid)
  on conflict (client_id, user_id) do nothing;
  perform private.log_audit(_agency, 'client.members_set', 'client', _client::text,
    jsonb_build_object('count', coalesce(cardinality(_user_ids), 0)));
end $$;

-- Grants -----------------------------------------------------------------------
revoke execute on function
  public.create_agency(text, text),
  public.update_agency(uuid, text, text),
  public.invite_member(uuid, text, text),
  public.revoke_invitation(uuid),
  public.invitation_preview(uuid),
  public.accept_invitation(uuid),
  public.change_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid),
  public.agency_team(uuid),
  public.create_client(uuid, text, text),
  public.set_client_members(uuid, uuid[])
from public, anon;
grant execute on function
  public.create_agency(text, text),
  public.update_agency(uuid, text, text),
  public.invite_member(uuid, text, text),
  public.revoke_invitation(uuid),
  public.invitation_preview(uuid),
  public.accept_invitation(uuid),
  public.change_member_role(uuid, uuid, text),
  public.remove_member(uuid, uuid),
  public.agency_team(uuid),
  public.create_client(uuid, text, text),
  public.set_client_members(uuid, uuid[])
to authenticated;
grant execute on function public.invitation_preview(uuid) to anon;
