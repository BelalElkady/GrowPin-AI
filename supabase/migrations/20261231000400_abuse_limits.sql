-- Limits on what one agency, or a visitor, can make GrowPin do or keep: AI summaries, invitation emails,
-- stored files nobody registered, and Meta deletion requests Meta never sent.

-- AI summaries and website answers -----------------------------------------------------------------
-- Each costs a model call outside the runs a plan counts. An agency may ask for 100 in 24 hours, and for
-- none once its trial has ended. The requests are kept apart from `digests`, whose rows are used again
-- and go with their file.
create table private.summary_requests (
  agency_id uuid not null references public.agencies on delete cascade,
  created_at timestamptz not null default now()
);
create index summary_requests_agency_idx on private.summary_requests (agency_id, created_at);
alter table private.summary_requests enable row level security;
revoke all on private.summary_requests from public, anon, authenticated;

-- After, not before: an insert that meets an existing row never gets here. The worker, which puts its own
-- jobs back, has no user.
create function private.count_summary_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('limit:' || new.agency_id::text, 0));
  if (select e.source from private.agency_entitlements(new.agency_id) e) = 'none' then raise exception 'GP:trial_ended'; end if;
  delete from private.summary_requests where agency_id = new.agency_id and created_at <= now() - interval '24 hours';
  if (select count(*) from private.summary_requests where agency_id = new.agency_id) >= 100 then
    raise exception 'GP:limit_summaries';
  end if;
  insert into private.summary_requests (agency_id) values (new.agency_id);
  return null;
end $$;
revoke execute on function private.count_summary_request() from public, anon, authenticated;
create trigger count_summary_request after insert or update on public.digests
  for each row when (new.status = 'pending') execute function private.count_summary_request();

-- Invitations -------------------------------------------------------------------------------------
-- Each one can send an email from GrowPin's address, and inviting someone again only replaces the last
-- invitation, so seats do not hold it back: 5 for one address and 50 for an agency in 24 hours.
create function private.enforce_invitation_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare _same int; _all int;
begin
  if auth.uid() is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('limit:' || new.agency_id::text, 0));
  select count(*) filter (where i.email = new.email), count(*) into _same, _all
    from public.invitations i where i.agency_id = new.agency_id and i.created_at > now() - interval '24 hours';
  if _same >= 5 or _all >= 50 then raise exception 'GP:limit_invitations'; end if;
  return new;
end $$;
revoke execute on function private.enforce_invitation_limit() from public, anon, authenticated;
create trigger enforce_invitation_limit before insert on public.invitations
  for each row execute function private.enforce_invitation_limit();

-- Stored files ------------------------------------------------------------------------------------
-- The browser uploads before anything is registered, so the number of files a folder takes in an hour is
-- limited here, and the sweep removes the ones that never got a row.
create function public.upload_room(_bucket text, _name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) < case _bucket when 'work-files' then 300 else 100 end
    from storage.objects o
   where o.bucket_id = _bucket
     and o.name like regexp_replace(_name, '[^/]*$', '') || '%'
     and o.created_at > now() - interval '1 hour'
$$;
revoke execute on function public.upload_room(text, text) from public, anon;
grant execute on function public.upload_room(text, text) to authenticated;

alter policy client_files_insert on storage.objects
  with check (bucket_id = 'client-files' and public.client_file_allowed(name, true) and public.upload_room(bucket_id, name));
alter policy work_files_object_insert on storage.objects
  with check (bucket_id = 'work-files' and public.work_file_allowed(name, true) and public.upload_room(bucket_id, name));
alter policy brand_logos_insert on storage.objects
  with check (bucket_id = 'brand-logos' and public.brand_logo_allowed(name) and public.upload_room(bucket_id, name));

-- As in 20261121000200_client_files.sql, and a file old enough to be swept is already too old to register
-- (45 minutes here, 1 hour in the sweep), as register_work_file does.
create or replace function private.check_client_file(
  _client uuid, _path text, _exts text[], _max_bytes bigint
) returns table (agency_id uuid, size_bytes bigint, mime text)
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _meta jsonb; _size bigint; _made timestamptz;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if _path is null
     or not public.client_file_allowed(_path, true)
     or split_part(_path, '/', 1) <> _agency::text
     or split_part(_path, '/', 2) <> _client::text then
    raise exception 'GP:invalid_input';
  end if;
  if not (substring(_path from '\.([a-z]+)$') = any (_exts)) then
    raise exception 'GP:unsupported_type';
  end if;
  select o.metadata, o.created_at into _meta, _made from storage.objects o
  where o.bucket_id = 'client-files' and o.name = _path;
  if not found or _made < now() - interval '45 minutes' then raise exception 'GP:not_found'; end if;
  begin
    _size := (_meta ->> 'size')::bigint;
  exception when others then
    raise exception 'GP:invalid_input';
  end;
  if _size is null or _size < 0 then raise exception 'GP:invalid_input'; end if;
  if _size > _max_bytes then raise exception 'GP:file_too_large'; end if;
  if exists (select 1 from public.client_documents d where d.storage_path = _path)
     or exists (select 1 from public.client_data_files f where f.storage_path = _path) then
    raise exception 'GP:invalid_input';
  end if;
  return query select _agency, _size, _meta ->> 'mimetype';
end $$;

-- As in 20261230000100_project_brand_kits.sql, and in projects and agencies that exist: client files
-- without a row, and logos no kit uses. A name that is not an id's folder is still left alone.
create or replace function public.worker_orphan_objects(_limit int) returns table (bucket text, path text)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
   where o.bucket_id in ('work-files', 'approval-previews', 'client-files', 'report-pdfs', 'brand-logos') and o.created_at < now() - interval '1 hour'
     and case
       when o.bucket_id = 'work-files' then not exists (select 1 from public.work_files f where f.storage_path = o.name)
       -- A folder that is not an id belongs to no link; only one that is gets cast.
       when o.bucket_id = 'approval-previews' then not exists (select 1 from public.approval_links l where l.previews_deleted_at is null and l.id =
              case when split_part(o.name, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then split_part(o.name, '/', 1)::uuid end)
       when o.bucket_id = 'brand-logos' then
         split_part(o.name, '/', 1) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
         and not exists (select 1 from public.client_brand_kits k where o.name in (k.logo_light, k.logo_dark))
         and not exists (select 1 from public.brand_kits k where o.name in (k.logo_light, k.logo_dark))
       when split_part(o.name, '/', 2) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
         case o.bucket_id
           when 'client-files' then
             not exists (select 1 from public.client_documents d where d.storage_path = o.name)
             and not exists (select 1 from public.client_data_files f where f.storage_path = o.name)
           else not exists (select 1 from public.clients c where c.id = split_part(o.name, '/', 2)::uuid)
         end
       else false
     end
   order by o.created_at, o.name
   limit least(greatest(coalesce(_limit, 0), 0), 1000)
$$;

-- Meta's deletion requests ------------------------------------------------------------------------
-- The website checks Meta's signature, but anyone can call the function behind it. The worker, which has
-- the app secret, keeps a copy in Vault, so that the database checks it too. Until it has, a request is
-- kept and the worker checks it, as before.
create extension if not exists pgcrypto with schema extensions;

create function public.worker_set_meta_secret(_secret text) returns void
language plpgsql security definer set search_path = '' as $$
declare _id uuid; _now text;
begin
  if _secret is null or btrim(_secret) = '' or char_length(_secret) > 4096 then raise exception 'GP:invalid_input'; end if;
  select s.id, s.decrypted_secret into _id, _now from vault.decrypted_secrets s where s.name = 'meta_app_secret';
  if _id is null then
    perform vault.create_secret(_secret, 'meta_app_secret');
  elsif _now is distinct from _secret then
    perform vault.update_secret(_id, _secret);
  end if;
end $$;
revoke execute on function public.worker_set_meta_secret(text) from public, anon, authenticated;
grant execute on function public.worker_set_meta_secret(text) to service_role;

create or replace function public.request_meta_deletion(_signed_request text) returns text
language plpgsql security definer set search_path = '' as $$
declare _code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12); _secret text;
begin
  if _signed_request is null or _signed_request = '' or char_length(_signed_request) > 4096 then
    raise exception 'GP:invalid_input';
  end if;
  select s.decrypted_secret into _secret from vault.decrypted_secrets s where s.name = 'meta_app_secret';
  -- <base64url signature>.<base64url payload>, signed over the payload as sent.
  if _secret is not null
     and rtrim(split_part(_signed_request, '.', 1), '=') is distinct from
         rtrim(translate(encode(extensions.hmac(split_part(_signed_request, '.', 2), _secret, 'sha256'), 'base64'), '+/', '-_'), '=') then
    raise exception 'GP:invalid_input';
  end if;
  insert into private.meta_deletions (code, signed_request) values (_code, _signed_request);
  return _code;
end $$;
