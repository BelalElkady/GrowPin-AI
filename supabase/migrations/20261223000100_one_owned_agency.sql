-- A person owns at most one agency, and may still belong to others by invitation. People who already
-- own several keep them, but cannot gain another.

-- Holds a lock on the person until the transaction ends, so two requests at once cannot both pass.
create function private.require_no_other_agency(_user uuid, _agency uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('owned_agency:' || _user::text, 0));
  if exists (select 1 from public.agency_members m
             where m.user_id = _user and m.role = 'owner' and m.agency_id is distinct from _agency) then
    raise exception 'GP:agency_limit';
  end if;
end $$;
revoke execute on function private.require_no_other_agency(uuid, uuid) from public, anon, authenticated;

create or replace function public.create_agency(_name text, _country text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
  _id uuid;
begin
  if _uid is null then raise exception 'GP:not_authenticated'; end if;
  perform private.require_no_other_agency(_uid);
  insert into public.agencies (name, country, created_by) values (btrim(_name), _country, _uid)
  returning id into _id;
  insert into public.agency_members (agency_id, user_id, role) values (_id, _uid, 'owner');
  insert into public.user_preferences (user_id, last_agency_id) values (_uid, _id)
  on conflict (user_id) do update set last_agency_id = excluded.last_agency_id;
  perform private.log_audit(_id, 'agency.created', 'agency', _id::text);
  return _id;
end $$;

create or replace function public.change_member_role(_agency uuid, _user uuid, _role text) returns void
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
  if _role = 'owner' and _current <> 'owner' then
    perform private.require_no_other_agency(_user, _agency);
  end if;
  update public.agency_members set role = _role where agency_id = _agency and user_id = _user;
  perform private.log_audit(_agency, 'member.role_changed', 'user', _user::text,
    jsonb_build_object('from', _current, 'to', _role));
end $$;
