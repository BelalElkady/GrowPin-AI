-- RLS policies. Writes beyond those below go through RPCs (security definer).

create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.agency_members theirs
      where theirs.user_id = profiles.id and public.is_agency_member(theirs.agency_id)
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy user_preferences_select on public.user_preferences for select to authenticated
  using (user_id = auth.uid());
create policy user_preferences_update on public.user_preferences for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and (last_agency_id is null or public.is_agency_member(last_agency_id)));

create policy agencies_select on public.agencies for select to authenticated
  using (public.is_agency_member(id));
create policy agency_members_select on public.agency_members for select to authenticated
  using (public.is_agency_member(agency_id));

create policy invitations_select on public.invitations for select to authenticated
  using (public.is_agency_manager(agency_id));
create policy audit_events_select on public.audit_events for select to authenticated
  using (public.is_agency_manager(agency_id));

create policy clients_select on public.clients for select to authenticated
  using (public.can_access_client(id));
create policy clients_update on public.clients for update to authenticated
  using (public.can_edit_client(id));
create policy clients_delete on public.clients for delete to authenticated
  using (public.is_agency_manager(agency_id));

create policy client_members_select on public.client_members for select to authenticated
  using (public.can_access_client(client_id));

create policy support_grants_select on public.support_grants for select to authenticated
  using (public.is_agency_manager(agency_id) or grantee_id = auth.uid());

create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = auth.uid());
