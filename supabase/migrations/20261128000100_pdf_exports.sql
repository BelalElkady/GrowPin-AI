-- M5c: PDF export. A strategist asks for a PDF of one report version; the worker renders the
-- client view (the shared page) with a headless browser and stores the file privately. The page
-- it renders is reached through a short-lived, internal share link that is revoked afterwards.
-- Rule 17: user actions only write rows; the worker does the work.

alter table public.share_links add column purpose text not null default 'share' check (purpose in ('share', 'pdf'));
-- Internal links used for rendering are not listed to people.
drop policy share_links_select on public.share_links;
create policy share_links_select on public.share_links for select to authenticated
  using (purpose = 'share' and public.can_edit_client(client_id));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-pdfs', 'report-pdfs', false, 26214400, array['application/pdf'])
on conflict do nothing;

create table public.pdf_exports (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs on delete cascade,
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  version int not null check (version >= 1),
  include_appendices boolean not null default false,
  qa_override boolean not null default false,
  status text not null default 'queued' check (status in ('queued', 'running', 'ready', 'failed')),
  attempts int not null default 0,
  lease_token uuid,
  lease_until timestamptz,
  link_id uuid references public.share_links on delete set null,
  storage_path text,
  size_bytes int,
  error text,
  requested_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index pdf_exports_run_idx on public.pdf_exports (run_id, created_at desc);
create index pdf_exports_queue_idx on public.pdf_exports (status, created_at) where status in ('queued', 'running');
alter table public.pdf_exports enable row level security;
create policy pdf_exports_select on public.pdf_exports for select to authenticated
  using (public.can_edit_client(client_id));
grant select on public.pdf_exports to authenticated;

-- Files are readable by people who may edit the client; only the worker writes them.
create function public.report_pdf_allowed(_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare _client uuid; _agency uuid;
begin
  if _name is null or _name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$' then return false; end if;
  _client := split_part(_name, '/', 2)::uuid;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if _agency is null or _agency <> split_part(_name, '/', 1)::uuid then return false; end if;
  return public.can_edit_client(_client);
exception when others then
  return false;
end $$;
revoke execute on function public.report_pdf_allowed(text) from public, anon;
grant execute on function public.report_pdf_allowed(text) to authenticated;
create policy report_pdfs_select on storage.objects for select to authenticated
  using (bucket_id = 'report-pdfs' and public.report_pdf_allowed(name));

-- Same rules as sharing: blocked reports never leave, one that did not pass QA needs an override
-- (audited), and the agency needs a brand kit. A repeat request for the same file returns the
-- export already waiting.
create function public.request_pdf_export(_run uuid, _version int, _appendices boolean, _override boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _r record; _latest int; _id uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.result, r.qa_verdict into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _r.result is null or _r.qa_verdict is null then raise exception 'GP:invalid_input'; end if;
  if _r.qa_verdict = 'blocked' then raise exception 'GP:share_blocked'; end if;
  if _r.qa_verdict <> 'pass' and coalesce(_override, false) is not true then raise exception 'GP:share_needs_override'; end if;
  select coalesce(max(version), 1) into _latest from public.report_versions where run_id = _run;
  if _version is null or _version < 1 or _version > _latest then raise exception 'GP:invalid_input'; end if;
  if not exists (select 1 from public.brand_kits k where k.agency_id = _r.agency_id) then raise exception 'GP:brand_kit_missing'; end if;
  select e.id into _id from public.pdf_exports e
   where e.run_id = _run and e.version = _version and e.include_appendices = coalesce(_appendices, false)
     and e.status in ('queued', 'running') limit 1;
  if _id is not null then return _id; end if;
  insert into public.pdf_exports (run_id, agency_id, client_id, version, include_appendices, qa_override, requested_by)
  values (_run, _r.agency_id, _r.client_id, _version, coalesce(_appendices, false), _r.qa_verdict <> 'pass', auth.uid())
  returning id into _id;
  perform private.log_audit(_r.agency_id, 'pdf.requested', 'run', _run::text,
    jsonb_build_object('export', _id, 'version', _version, 'qa_override', _r.qa_verdict <> 'pass', 'appendices', coalesce(_appendices, false)));
  if _r.qa_verdict <> 'pass' then
    perform private.log_audit(_r.agency_id, 'pdf.qa_override', 'run', _run::text, jsonb_build_object('export', _id, 'qa_verdict', _r.qa_verdict));
  end if;
  return _id;
end $$;
revoke execute on function public.request_pdf_export(uuid, int, boolean, boolean) from public, anon;
grant execute on function public.request_pdf_export(uuid, int, boolean, boolean) to authenticated;

-- Worker: takes the next export (or one whose worker died), up to 3 attempts, and mints the
-- short-lived internal link the renderer will open.
create function public.worker_claim_pdf(_lease_seconds int)
returns table (export_id uuid, token text, language text, lease_token uuid, attempt int, agency_id uuid, client_id uuid)
language plpgsql security definer set search_path = '' as $$
declare _e record; _t uuid := gen_random_uuid(); _tok text; _link uuid; _lang text;
begin
  update public.pdf_exports e set status = 'failed', error = 'worker_error', finished_at = now(), lease_token = null
   where e.status = 'running' and e.attempts >= 3 and e.lease_until < now();
  select * into _e from public.pdf_exports e
   where (e.status = 'queued' or (e.status = 'running' and e.lease_until < now())) and e.attempts < 3
   order by e.created_at, e.id limit 1 for update skip locked;
  if not found then return; end if;
  select r.language into _lang from public.runs r where r.id = _e.run_id and r.result is not null;
  if _lang is null then
    update public.pdf_exports set status = 'failed', error = 'not_found', finished_at = now(), lease_token = null where id = _e.id;
    return;
  end if;
  if _e.link_id is not null then update public.share_links set revoked_at = now() where id = _e.link_id and revoked_at is null; end if;
  _tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.share_links (run_id, agency_id, client_id, token, version, include_appendices, expires_at, created_by, purpose)
  values (_e.run_id, _e.agency_id, _e.client_id, _tok, _e.version, _e.include_appendices, now() + interval '15 minutes', _e.requested_by, 'pdf')
  returning id into _link;
  update public.pdf_exports e
     set status = 'running', attempts = e.attempts + 1, lease_token = _t, link_id = _link,
         lease_until = now() + make_interval(secs => greatest(coalesce(_lease_seconds, 300), 30))
   where e.id = _e.id;
  return query select _e.id, _tok, _lang, _t, _e.attempts + 1, _e.agency_id, _e.client_id;
end $$;

create function public.worker_finish_pdf(_id uuid, _token uuid, _path text, _size int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare _e record;
begin
  select * into _e from public.pdf_exports e where e.id = _id and e.lease_token = _token and e.status = 'running' for update;
  if not found then return false; end if;
  if _path is distinct from (_e.agency_id::text || '/' || _e.client_id::text || '/' || _e.id::text || '.pdf') or _size is null or _size < 1 then
    raise exception 'GP:invalid_input';
  end if;
  update public.pdf_exports set status = 'ready', storage_path = _path, size_bytes = _size, error = null,
         finished_at = now(), lease_token = null, lease_until = null where id = _id;
  if _e.link_id is not null then update public.share_links set revoked_at = now() where id = _e.link_id and revoked_at is null; end if;
  perform private.log_audit(_e.agency_id, 'pdf.ready', 'run', _e.run_id::text, jsonb_build_object('export', _id));
  return true;
end $$;

-- A retry puts the export back in the queue (until the 3 attempts are used); otherwise it fails.
create function public.worker_fail_pdf(_id uuid, _token uuid, _error text, _retry boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare _e record;
begin
  select * into _e from public.pdf_exports e where e.id = _id and e.lease_token = _token and e.status = 'running' for update;
  if not found then return false; end if;
  if _e.link_id is not null then update public.share_links set revoked_at = now() where id = _e.link_id and revoked_at is null; end if;
  if coalesce(_retry, false) and _e.attempts < 3 then
    update public.pdf_exports set status = 'queued', lease_token = null, lease_until = null where id = _id;
  else
    update public.pdf_exports set status = 'failed', error = left(coalesce(_error, 'worker_error'), 100), finished_at = now(),
           lease_token = null, lease_until = null where id = _id;
  end if;
  return true;
end $$;

revoke execute on function public.worker_claim_pdf(int), public.worker_finish_pdf(uuid, uuid, text, int), public.worker_fail_pdf(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.worker_claim_pdf(int), public.worker_finish_pdf(uuid, uuid, text, int), public.worker_fail_pdf(uuid, uuid, text, boolean) to service_role;
