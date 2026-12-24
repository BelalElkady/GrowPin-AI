-- Takes a project back to its agency's brand kit, by whoever may edit the project. Refused when the
-- agency has none, which would leave the project's clients with nothing to see. The website deletes the
-- logos afterwards.
create function public.reset_project_brand_kit(_client uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if not exists (select 1 from public.brand_kits b where b.agency_id = _agency) then raise exception 'GP:brand_kit_missing'; end if;
  delete from public.client_brand_kits where client_id = _client;
  -- Already back: nothing to do, and nothing to record.
  if not found then return; end if;
  perform private.log_audit(_agency, 'project.brand_kit_reset', 'client', _client::text);
end $$;
revoke execute on function public.reset_project_brand_kit(uuid) from public, anon;
grant execute on function public.reset_project_brand_kit(uuid) to authenticated;
