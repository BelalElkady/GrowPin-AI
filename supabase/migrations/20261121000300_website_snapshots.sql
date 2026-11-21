-- Website snapshots: what the guarded reader fetched from a client's site. Rows are written only
-- through record_website_snapshot (the app runs the fetch; the database never trusts it blindly).

create table public.website_snapshots (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  url text not null check (char_length(url) <= 2048 and url ~* '^https?://'),
  status text not null check (status in ('ok', 'failed')),
  error text check (error in ('blocked', 'unreachable', 'not_html', 'too_large', 'timeout', 'no_text')),
  pages jsonb not null default '[]' check (jsonb_typeof(pages) = 'array'),
  text_content text,
  fetched_at timestamptz not null default now(),
  created_by uuid references auth.users,
  check ((status = 'ok' and error is null) or (status = 'failed' and error is not null))
);

create index website_snapshots_client_idx on public.website_snapshots (client_id, fetched_at desc);

alter table public.website_snapshots enable row level security;
create policy website_snapshots_select on public.website_snapshots
  for select to authenticated using (public.can_access_client(client_id));
grant select on public.website_snapshots to authenticated;

create function public.record_website_snapshot(
  _client uuid, _url text, _status text, _error text, _pages jsonb, _text text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _id uuid; _page jsonb;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _url is null or char_length(_url) > 2048 or _url !~* '^https?://' or _url ~ '[[:cntrl:][:space:]]'
     or _status is null or _status not in ('ok', 'failed') then
    raise exception 'GP:invalid_input';
  end if;
  if _status = 'ok' then
    if _error is not null or _text is null or btrim(_text) = '' then raise exception 'GP:invalid_input'; end if;
  else
    if _error is null or _error not in ('blocked', 'unreachable', 'not_html', 'too_large', 'timeout', 'no_text')
       or _text is not null or _pages is distinct from '[]'::jsonb then
      raise exception 'GP:invalid_input';
    end if;
  end if;
  if _pages is not null then
    if jsonb_typeof(_pages) <> 'array' or jsonb_array_length(_pages) > 5 or pg_column_size(_pages) > 65536 then
      raise exception 'GP:invalid_input';
    end if;
    for _page in select value from jsonb_array_elements(_pages) loop
      if jsonb_typeof(_page) <> 'object'
         or jsonb_typeof(_page -> 'url') is distinct from 'string'
         or (_page ->> 'url') !~* '^https?://' or char_length(_page ->> 'url') > 2048
         or (_page ? 'fetchedAt' and jsonb_typeof(_page -> 'fetchedAt') <> 'string') then
        raise exception 'GP:invalid_input';
      end if;
    end loop;
  end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  insert into public.website_snapshots (agency_id, client_id, url, status, error, pages, text_content, created_by)
  values (_agency, _client, _url, _status, _error, coalesce(_pages, '[]'::jsonb), left(_text, 500000), auth.uid())
  returning id into _id;
  perform private.log_audit(_agency, 'website.read', 'client', _client::text,
    jsonb_build_object('snapshot_id', _id, 'status', _status));
  return _id;
end $$;

revoke execute on function public.record_website_snapshot(uuid, text, text, text, jsonb, text) from public, anon;
grant execute on function public.record_website_snapshot(uuid, text, text, text, jsonb, text) to authenticated;

-- set_client_fact -------------------------------------------------------------
-- Same function as before, now accepting from_website with the id of an ok snapshot of the same
-- client. Every cited row is locked with FOR KEY SHARE so a concurrent delete cannot leave a
-- dangling reference.
create or replace function public.set_client_fact(
  _client uuid, _field text, _value jsonb, _source public.fact_source, _source_ref jsonb default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _ref_id uuid; _ref jsonb := _source_ref; _found uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _source = 'ai_suggestion' then raise exception 'GP:invalid_input'; end if;
  if _source in ('verified', 'client_provided', 'assumption', 'outdated', 'missing')
     and _source_ref is not null then
    raise exception 'GP:invalid_input';
  end if;
  if _source in ('from_document', 'from_data_file', 'from_website') then
    if _source_ref is null or jsonb_typeof(_source_ref) <> 'object' then
      raise exception 'GP:invalid_input';
    end if;
    begin
      _ref_id := (_source_ref ->> case _source
        when 'from_document' then 'document_id'
        when 'from_data_file' then 'data_file_id'
        else 'snapshot_id' end)::uuid;
    exception when others then
      raise exception 'GP:invalid_input';
    end;
    if _ref_id is null then raise exception 'GP:invalid_input'; end if;
    if _source = 'from_document' then
      select d.id into _found from public.client_documents d
      where d.id = _ref_id and d.client_id = _client for key share;
      if _found is null then raise exception 'GP:invalid_input'; end if;
      _ref := jsonb_build_object('document_id', _ref_id);
    elsif _source = 'from_data_file' then
      select f.id into _found from public.client_data_files f
      where f.id = _ref_id and f.client_id = _client for key share;
      if _found is null then raise exception 'GP:invalid_input'; end if;
      _ref := jsonb_build_object('data_file_id', _ref_id);
    else
      select s.id into _found from public.website_snapshots s
      where s.id = _ref_id and s.client_id = _client and s.status = 'ok' for key share;
      if _found is null then raise exception 'GP:invalid_input'; end if;
      _ref := jsonb_build_object('snapshot_id', _ref_id);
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
