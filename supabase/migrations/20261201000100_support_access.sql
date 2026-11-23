-- M7b: support access. An agency owner can let GrowPin support look at ONE client for a limited
-- time (24 hours, 72 hours or 7 days). It is read-only (nothing grants edit rights), visible to the
-- agency, revocable at any time, and every page the support person opens is written to the audit
-- log, which the agency's owners and admins can read. README rule 7.

-- A grant to "GrowPin support" has no named person: any platform admin may use it while it lasts.
alter table public.support_grants alter column grantee_id drop not null;

create or replace function public.can_access_client(_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.clients c
    where c.id = _client
      and (
        public.is_agency_manager(c.agency_id)
        or (
          public.is_agency_member(c.agency_id)
          and exists (
            select 1 from public.client_members cm
            where cm.client_id = c.id and cm.user_id = auth.uid()
          )
        )
        or exists (
          select 1 from public.support_grants g
          where g.client_id = c.id
            and (g.grantee_id = auth.uid() or (g.grantee_id is null and public.is_platform_admin()))
            and g.revoked_at is null and g.expires_at > now()
        )
      )
  )
$$;

drop policy support_grants_select on public.support_grants;
create policy support_grants_select on public.support_grants for select to authenticated
  using (public.is_agency_manager(agency_id) or grantee_id = auth.uid() or (grantee_id is null and public.is_platform_admin()));

-- Owners only. A new grant replaces the one in force for the client, so there is never a doubt
-- about which window applies.
create function public.grant_support_access(_client uuid, _hours int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _id uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if _agency is null then raise exception 'GP:not_found'; end if;
  if public.agency_role(_agency) is distinct from 'owner' then raise exception 'GP:not_allowed'; end if;
  if _hours is null or _hours not in (24, 72, 168) then raise exception 'GP:invalid_input'; end if;
  update public.support_grants set revoked_at = now()
   where client_id = _client and grantee_id is null and revoked_at is null and expires_at > now();
  insert into public.support_grants (client_id, agency_id, grantee_id, granted_by, expires_at)
  values (_client, _agency, null, auth.uid(), now() + make_interval(hours => _hours))
  returning id into _id;
  perform private.log_audit(_agency, 'support.granted', 'client', _client::text, jsonb_build_object('grant', _id, 'hours', _hours));
  return _id;
end $$;

create function public.revoke_support_access(_grant uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _g record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select g.id, g.agency_id, g.client_id into _g from public.support_grants g where g.id = _grant for update;
  if not found then raise exception 'GP:not_found'; end if;
  if public.agency_role(_g.agency_id) is distinct from 'owner' then raise exception 'GP:not_allowed'; end if;
  update public.support_grants set revoked_at = now() where id = _grant and revoked_at is null;
  perform private.log_audit(_g.agency_id, 'support.revoked', 'client', _g.client_id::text, jsonb_build_object('grant', _grant));
end $$;

-- For the person using a grant: which client of this agency may I look at, and until when?
-- (A non-member cannot read the agency or the grant table directly.)
create function public.support_agency_access(_agency uuid)
returns table (grant_id uuid, client_id uuid, client_name text, expires_at timestamptz, agency_name text, agency_country text)
language sql stable security definer set search_path = '' as $$
  select g.id, g.client_id, c.name, g.expires_at, a.name, a.country
    from public.support_grants g
    join public.clients c on c.id = g.client_id
    join public.agencies a on a.id = g.agency_id
   where g.agency_id = _agency and auth.uid() is not null
     and g.revoked_at is null and g.expires_at > now()
     and (g.grantee_id = auth.uid() or (g.grantee_id is null and public.is_platform_admin()))
   order by g.expires_at desc
   limit 1
$$;

-- Written for every page a support person opens, so the agency sees what was looked at.
create function public.record_support_view(_agency uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _g record;
begin
  select * into _g from public.support_agency_access(_agency);
  if not found then return; end if;
  perform private.log_audit(_agency, 'support.viewed', 'client', _g.client_id::text, jsonb_build_object('grant', _g.grant_id));
end $$;

-- The platform admin's list of what is open to support right now: names and times only.
create function public.admin_list_support_grants()
returns table (grant_id uuid, agency_id uuid, agency_name text, client_id uuid, client_name text, expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_platform_admin();
  return query
    select g.id, g.agency_id, a.name, g.client_id, c.name, g.expires_at
      from public.support_grants g
      join public.agencies a on a.id = g.agency_id
      join public.clients c on c.id = g.client_id
     where g.revoked_at is null and g.expires_at > now() and g.grantee_id is null
     order by g.expires_at;
end $$;

revoke execute on function
  public.grant_support_access(uuid, int), public.revoke_support_access(uuid), public.support_agency_access(uuid),
  public.record_support_view(uuid), public.admin_list_support_grants()
from public, anon;
grant execute on function
  public.grant_support_access(uuid, int), public.revoke_support_access(uuid), public.support_agency_access(uuid),
  public.record_support_view(uuid), public.admin_list_support_grants()
to authenticated;
