-- Deleting a project (a row in clients). Everything it holds goes with it, for good: runs and
-- reports, posts with the client's answers, files, contacts, connected accounts (their secrets too,
-- by trigger) and links. The agency's used runs stay counted (private.run_usage).

-- delete_project is the only way: it checks the name and running work, and writes to the log.
drop policy clients_delete on public.clients;
revoke delete on public.clients from authenticated;

-- A name as a person reads and types it: a browser shows several spaces as one, and an accent can be
-- stored in two ways. Keep in step with sameProjectName in src/lib/clients/delete.ts.
create function private.typed_name(_name text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(normalize(_name, NFC), '\s+', ' ', 'g'))
$$;
revoke execute on function private.typed_name(text) from public, anon, authenticated;

create function private.project_is_busy(_client uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.runs r
                  where r.client_id = _client and r.status in ('queued', 'running', 'waiting_for_input'))
$$;
revoke execute on function private.project_is_busy(uuid) from public, anon, authenticated;

-- What the confirmation lists.
create function public.project_contents(_client uuid)
returns table (reports int, posts int, approvals int, files int, contacts int, accounts int, busy boolean)
language plpgsql stable security definer set search_path = '' as $$
declare _agency uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if not found or not public.can_access_client(_client) then raise exception 'GP:not_found'; end if;
  if not public.is_agency_manager(_agency) then raise exception 'GP:not_allowed'; end if;
  return query select
    (select count(*)::int from public.runs r where r.client_id = _client and r.result is not null),
    (select count(*)::int from public.posts p where p.client_id = _client),
    (select count(*)::int from public.approval_items i where i.client_id = _client and i.decision is not null),
    (select count(*)::int from public.client_documents d where d.client_id = _client)
      + (select count(*)::int from public.client_data_files f where f.client_id = _client)
      + (select count(*)::int from public.work_files w where w.client_id = _client and w.removed_at is null),
    (select count(*)::int from public.client_contacts k where k.client_id = _client),
    (select count(*)::int from public.client_accounts a where a.client_id = _client),
    private.project_is_busy(_client);
end $$;

create function public.delete_project(_client uuid, _name text) returns void
language plpgsql security definer set search_path = '' as $$
declare _c record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  -- The lock also holds back a run being started, which references this row.
  select c.agency_id, c.name into _c from public.clients c where c.id = _client for update;
  if not found or not public.can_access_client(_client) then raise exception 'GP:not_found'; end if;
  if not public.is_agency_manager(_c.agency_id) then raise exception 'GP:not_allowed'; end if;
  if private.typed_name(_name) is distinct from private.typed_name(_c.name) then raise exception 'GP:name_mismatch'; end if;
  if private.project_is_busy(_client) then raise exception 'GP:project_busy'; end if;
  delete from public.clients where id = _client;
  perform private.log_audit(_c.agency_id, 'client.deleted', 'client', _client::text, jsonb_build_object('name', _c.name));
end $$;

revoke execute on function public.project_contents(uuid), public.delete_project(uuid, text) from public, anon;
grant execute on function public.project_contents(uuid), public.delete_project(uuid, text) to authenticated;

-- As in 20261222000500_approvals.sql, and the documents, data files and PDFs of deleted projects.
-- Those two buckets are swept only by project: a file of a project that exists is never taken, and
-- neither is a name that holds no project id.
create or replace function public.worker_orphan_objects(_limit int) returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('work-files', 'approval-previews', 'client-files', 'report-pdfs') and o.created_at < now() - interval '1 hour'
     and case
       when o.bucket_id = 'work-files' then not exists (select 1 from public.work_files f where f.storage_path = o.name)
       -- A folder that is not an id belongs to no link; only one that is gets cast.
       when o.bucket_id = 'approval-previews' then not exists (select 1 from public.approval_links l where l.previews_deleted_at is null and l.id =
              case when split_part(o.name, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then split_part(o.name, '/', 1)::uuid end)
       when split_part(o.name, '/', 2) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
         then not exists (select 1 from public.clients c where c.id = split_part(o.name, '/', 2)::uuid)
       else false
     end
   order by o.created_at, o.name
   limit least(greatest(coalesce(_limit, 0), 0), 1000)
$$;
