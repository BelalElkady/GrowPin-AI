-- Access helpers. security definer so they read membership tables regardless of RLS
-- (policies on those tables call these helpers; this avoids recursion).

create function public.agency_role(_agency uuid) returns text
language sql stable security definer set search_path = '' as $$
  select m.role from public.agency_members m
  where m.agency_id = _agency and m.user_id = auth.uid()
$$;

create function public.is_agency_member(_agency uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.agency_members m
    where m.agency_id = _agency and m.user_id = auth.uid()
  )
$$;

create function public.is_agency_manager(_agency uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.agency_role(_agency) in ('owner', 'admin'), false)
$$;

create function public.can_write_in_agency(_agency uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.agency_role(_agency) in ('owner', 'admin', 'strategist'), false)
$$;

create function public.can_access_client(_client uuid) returns boolean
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
          where g.client_id = c.id and g.grantee_id = auth.uid()
            and g.revoked_at is null and g.expires_at > now()
        )
      )
  )
$$;

create function public.can_edit_client(_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.clients c
    where c.id = _client
      and (
        public.is_agency_manager(c.agency_id)
        or (
          public.agency_role(c.agency_id) = 'strategist'
          and exists (
            select 1 from public.client_members cm
            where cm.client_id = c.id and cm.user_id = auth.uid()
          )
        )
      )
  )
$$;

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins p where p.user_id = auth.uid())
$$;

revoke execute on function
  public.agency_role(uuid), public.is_agency_member(uuid), public.is_agency_manager(uuid),
  public.can_write_in_agency(uuid), public.can_access_client(uuid), public.can_edit_client(uuid),
  public.is_platform_admin()
from public, anon;
grant execute on function
  public.agency_role(uuid), public.is_agency_member(uuid), public.is_agency_manager(uuid),
  public.can_write_in_agency(uuid), public.can_access_client(uuid), public.can_edit_client(uuid),
  public.is_platform_admin()
to authenticated;
