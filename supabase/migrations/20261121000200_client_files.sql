-- Client files: a private Storage bucket plus document and data-file tables.
-- Object paths are <agency_id>/<client_id>/<file_id>.<ext>. Storage access is decided by
-- client_file_allowed(); table writes go through RPCs only.

insert into storage.buckets (id, name, public, file_size_limit)
values ('client-files', 'client-files', false, 26214400)
on conflict do nothing;

-- Path predicate --------------------------------------------------------------
-- True only for a well-formed path whose client belongs to the agency in the path and which the
-- caller may write (editors) or read (anyone who can access the client). Any malformed input,
-- including uuid-shaped garbage that fails the cast, returns false and never raises.
create function public.client_file_allowed(_name text, _write boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare _agency uuid; _client uuid;
begin
  if _name is null or _write is null then return false; end if;
  if _name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|docx|pptx|txt|csv|xlsx)$' then
    return false;
  end if;
  _client := split_part(_name, '/', 2)::uuid;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  if _agency is null or _agency <> split_part(_name, '/', 1)::uuid then return false; end if;
  if _write then return public.can_edit_client(_client); end if;
  return public.can_access_client(_client);
exception when others then
  return false;
end $$;

revoke execute on function public.client_file_allowed(text, boolean) from public, anon;
grant execute on function public.client_file_allowed(text, boolean) to authenticated;

create policy client_files_select on storage.objects
  for select to authenticated
  using (bucket_id = 'client-files' and public.client_file_allowed(name, false));
create policy client_files_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'client-files' and public.client_file_allowed(name, true));
create policy client_files_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'client-files' and public.client_file_allowed(name, true));

-- Tables ----------------------------------------------------------------------
create table public.client_documents (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime text,
  size_bytes bigint,
  storage_path text not null unique,
  parse_status text not null default 'pending' check (parse_status in ('pending', 'parsed', 'failed')),
  parse_error text,
  text_content text,
  page_count int,
  uploaded_by uuid references auth.users,
  created_at timestamptz not null default now()
);

create table public.client_data_files (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime text,
  size_bytes bigint,
  storage_path text not null unique,
  parse_status text not null default 'pending' check (parse_status in ('pending', 'parsed', 'failed')),
  parse_error text,
  kind text not null check (kind in ('ad_platform', 'analytics', 'crm', 'other')),
  period_start date,
  period_end date,
  summary jsonb,
  masked_columns text[],
  parsed_preview jsonb,
  uploaded_by uuid references auth.users,
  created_at timestamptz not null default now(),
  check (period_end >= period_start)
);

create index client_documents_client_idx on public.client_documents (client_id);
create index client_data_files_client_idx on public.client_data_files (client_id);

alter table public.client_documents enable row level security;
alter table public.client_data_files enable row level security;
create policy client_documents_select on public.client_documents
  for select to authenticated using (public.can_access_client(client_id));
create policy client_data_files_select on public.client_data_files
  for select to authenticated using (public.can_access_client(client_id));
grant select on public.client_documents, public.client_data_files to authenticated;


-- Registration ----------------------------------------------------------------
-- The browser uploads straight to Storage (policies above); registering then records the object
-- using the size and type Storage itself reports, never values sent by the caller.
create function private.check_client_file(
  _client uuid, _path text, _exts text[], _max_bytes bigint
) returns table (agency_id uuid, size_bytes bigint, mime text)
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _meta jsonb; _size bigint;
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
  select o.metadata into _meta from storage.objects o
  where o.bucket_id = 'client-files' and o.name = _path;
  if not found then raise exception 'GP:not_found'; end if;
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

create function public.register_client_document(_client uuid, _path text, _file_name text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare _chk record; _id uuid;
begin
  select * into _chk from private.check_client_file(_client, _path, array['pdf', 'docx', 'pptx', 'txt'], 10485760);
  if _file_name is null or char_length(_file_name) not between 1 and 255 then
    raise exception 'GP:invalid_input';
  end if;
  insert into public.client_documents (agency_id, client_id, file_name, mime, size_bytes, storage_path, uploaded_by)
  values (_chk.agency_id, _client, _file_name, _chk.mime, _chk.size_bytes, _path, auth.uid())
  returning id into _id;
  perform private.log_audit(_chk.agency_id, 'document.uploaded', 'client', _client::text,
    jsonb_build_object('document_id', _id));
  return _id;
end $$;

create function public.register_client_data_file(
  _client uuid, _path text, _file_name text, _kind text,
  _period_start date default null, _period_end date default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _chk record; _id uuid;
begin
  select * into _chk from private.check_client_file(_client, _path, array['csv', 'xlsx'], 26214400);
  if _file_name is null or char_length(_file_name) not between 1 and 255
     or _kind is null or _kind not in ('ad_platform', 'analytics', 'crm', 'other')
     or (_period_start is not null and _period_end is not null and _period_end < _period_start) then
    raise exception 'GP:invalid_input';
  end if;
  insert into public.client_data_files (agency_id, client_id, file_name, mime, size_bytes, storage_path,
    kind, period_start, period_end, uploaded_by)
  values (_chk.agency_id, _client, _file_name, _chk.mime, _chk.size_bytes, _path,
    _kind, _period_start, _period_end, auth.uid())
  returning id into _id;
  perform private.log_audit(_chk.agency_id, 'data_file.uploaded', 'client', _client::text,
    jsonb_build_object('data_file_id', _id, 'kind', _kind));
  return _id;
end $$;

-- Parse results ---------------------------------------------------------------
-- An unknown id and a row the caller cannot edit give the same error, so ids cannot be probed.
create function public.finish_client_document(_id uuid, _text text, _pages int) returns void
language plpgsql security definer set search_path = '' as $$
declare _client uuid; _status text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select d.client_id, d.parse_status into _client, _status
  from public.client_documents d where d.id = _id for update;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _status <> 'pending' or _text is null or (_pages is not null and _pages < 0) then
    raise exception 'GP:invalid_input';
  end if;
  update public.client_documents
    set parse_status = 'parsed', parse_error = null, text_content = left(_text, 1000000), page_count = _pages
  where id = _id;
end $$;

create function public.fail_client_document(_id uuid, _error text) returns void
language plpgsql security definer set search_path = '' as $$
declare _client uuid; _status text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select d.client_id, d.parse_status into _client, _status
  from public.client_documents d where d.id = _id for update;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _status <> 'pending' or _error is null or _error not in ('no_text', 'corrupt', 'too_many_rows', 'unsupported') then
    raise exception 'GP:invalid_input';
  end if;
  update public.client_documents set parse_status = 'failed', parse_error = _error where id = _id;
end $$;

create function public.finish_client_data_file(_id uuid, _summary jsonb, _masked text[], _preview jsonb)
returns void
language plpgsql security definer set search_path = '' as $$
declare _client uuid; _status text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select f.client_id, f.parse_status into _client, _status
  from public.client_data_files f where f.id = _id for update;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _status <> 'pending'
     or pg_column_size(_summary) > 1048576 or pg_column_size(_preview) > 1048576 then
    raise exception 'GP:invalid_input';
  end if;
  update public.client_data_files
    set parse_status = 'parsed', parse_error = null, summary = _summary,
        masked_columns = _masked, parsed_preview = _preview
  where id = _id;
end $$;

create function public.fail_client_data_file(_id uuid, _error text) returns void
language plpgsql security definer set search_path = '' as $$
declare _client uuid; _status text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select f.client_id, f.parse_status into _client, _status
  from public.client_data_files f where f.id = _id for update;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _status <> 'pending' or _error is null or _error not in ('no_text', 'corrupt', 'too_many_rows', 'unsupported') then
    raise exception 'GP:invalid_input';
  end if;
  update public.client_data_files set parse_status = 'failed', parse_error = _error where id = _id;
end $$;

-- Deletion --------------------------------------------------------------------
-- Facts that cited the file keep their value but are relabelled outdated. The app removes the
-- Storage object using the returned path.
create function public.delete_client_document(_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare _client uuid; _agency uuid; _path text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select d.client_id, d.agency_id, d.storage_path into _client, _agency, _path
  from public.client_documents d where d.id = _id for update;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  delete from public.client_documents where id = _id;
  update public.client_facts
    set source = 'outdated', source_ref = null, updated_at = now()
  where client_id = _client and source = 'from_document' and source_ref ->> 'document_id' = _id::text;
  perform private.log_audit(_agency, 'document.deleted', 'client', _client::text,
    jsonb_build_object('document_id', _id));
  return _path;
end $$;

create function public.delete_client_data_file(_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare _client uuid; _agency uuid; _path text;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select f.client_id, f.agency_id, f.storage_path into _client, _agency, _path
  from public.client_data_files f where f.id = _id for update;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  delete from public.client_data_files where id = _id;
  update public.client_facts
    set source = 'outdated', source_ref = null, updated_at = now()
  where client_id = _client and source = 'from_data_file' and source_ref ->> 'data_file_id' = _id::text;
  perform private.log_audit(_agency, 'data_file.deleted', 'client', _client::text,
    jsonb_build_object('data_file_id', _id));
  return _path;
end $$;

-- set_client_fact -------------------------------------------------------------
-- Same function as before, now resolving from_document / from_data_file references to rows of
-- the same client (any parse status). from_website stays rejected until snapshots exist.
create or replace function public.set_client_fact(
  _client uuid, _field text, _value jsonb, _source public.fact_source, _source_ref jsonb default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _ref_id uuid; _ref jsonb := _source_ref;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _source = 'ai_suggestion' then raise exception 'GP:invalid_input'; end if;
  if _source in ('verified', 'client_provided', 'assumption', 'outdated', 'missing')
     and _source_ref is not null then
    raise exception 'GP:invalid_input';
  end if;
  if _source = 'from_website' then
    raise exception 'GP:invalid_input';
  end if;
  if _source in ('from_document', 'from_data_file') then
    if _source_ref is null or jsonb_typeof(_source_ref) <> 'object' then
      raise exception 'GP:invalid_input';
    end if;
    begin
      _ref_id := (_source_ref ->> case _source when 'from_document' then 'document_id' else 'data_file_id' end)::uuid;
    exception when others then
      raise exception 'GP:invalid_input';
    end;
    if _ref_id is null then raise exception 'GP:invalid_input'; end if;
    if _source = 'from_document' then
      if not exists (select 1 from public.client_documents d where d.id = _ref_id and d.client_id = _client) then
        raise exception 'GP:invalid_input';
      end if;
      _ref := jsonb_build_object('document_id', _ref_id);
    else
      if not exists (select 1 from public.client_data_files f where f.id = _ref_id and f.client_id = _client) then
        raise exception 'GP:invalid_input';
      end if;
      _ref := jsonb_build_object('data_file_id', _ref_id);
    end if;
  end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  insert into public.client_facts (agency_id, client_id, field, value, source, source_ref, contributed_by)
  values (_agency, _client, _field, _value, _source, _ref, auth.uid())
  on conflict (client_id, field) do update
    set value = excluded.value, source = excluded.source, source_ref = excluded.source_ref,
        contributed_by = excluded.contributed_by, updated_at = now();
  perform private.log_audit(_agency, 'fact.set', 'client', _client::text,
    jsonb_build_object('field', _field, 'source', _source));
end $$;

revoke execute on function
  public.register_client_document(uuid, text, text),
  public.register_client_data_file(uuid, text, text, text, date, date),
  public.finish_client_document(uuid, text, int),
  public.fail_client_document(uuid, text),
  public.finish_client_data_file(uuid, jsonb, text[], jsonb),
  public.fail_client_data_file(uuid, text),
  public.delete_client_document(uuid),
  public.delete_client_data_file(uuid)
from public, anon;
grant execute on function
  public.register_client_document(uuid, text, text),
  public.register_client_data_file(uuid, text, text, text, date, date),
  public.finish_client_document(uuid, text, int),
  public.fail_client_document(uuid, text),
  public.finish_client_data_file(uuid, jsonb, text[], jsonb),
  public.fail_client_data_file(uuid, text),
  public.delete_client_document(uuid),
  public.delete_client_data_file(uuid)
to authenticated;
