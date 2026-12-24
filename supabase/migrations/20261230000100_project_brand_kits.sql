-- A project may have a brand kit of its own. Without one it uses its agency's (brand_kits). What a
-- client sees reads the kit through private.project_brand, and never the two tables directly.

create table public.client_brand_kits (
  client_id uuid primary key references public.clients on delete cascade,
  agency_id uuid not null references public.agencies on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 100),
  primary_color text not null check (primary_color ~ '^#[0-9a-fA-F]{6}$'),
  accent_color text not null check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  contact_line text not null default '' check (char_length(contact_line) <= 200),
  footer_text text not null default '' check (char_length(footer_text) <= 300),
  logo_light text check (logo_light ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  logo_dark text check (logo_dark ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$'),
  updated_by uuid references auth.users on delete set null,
  updated_at timestamptz not null default now()
);
create index client_brand_kits_agency_idx on public.client_brand_kits (agency_id);
alter table public.client_brand_kits enable row level security;
create policy client_brand_kits_select on public.client_brand_kits for select to authenticated
  using (public.can_access_client(client_id));
revoke all on public.client_brand_kits from anon, authenticated;
grant select on public.client_brand_kits to authenticated;

-- The kit clients of a project see: its own, else its agency's. No row when there is neither.
create function private.project_brand(_client uuid)
returns table (display_name text, primary_color text, accent_color text, contact_line text, footer_text text, logo_light text, logo_dark text)
language sql stable security definer set search_path = '' as $$
  select k.display_name, k.primary_color, k.accent_color, k.contact_line, k.footer_text, k.logo_light, k.logo_dark
    from (select 1 as place, p.display_name, p.primary_color, p.accent_color, p.contact_line, p.footer_text, p.logo_light, p.logo_dark
            from public.client_brand_kits p where p.client_id = _client
          union all
          select 2, b.display_name, b.primary_color, b.accent_color, b.contact_line, b.footer_text, b.logo_light, b.logo_dark
            from public.brand_kits b join public.clients c on c.agency_id = b.agency_id where c.id = _client) k
   order by k.place limit 1
$$;
revoke execute on function private.project_brand(uuid) from public, anon, authenticated;

-- Logos: an agency's are in the folder of its id, a project's in the folder of the project's id. A
-- project never points at its agency's file, which goes when the agency replaces its logo.
create or replace function public.brand_logo_allowed(_name text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare _folder uuid;
begin
  if _name is null or _name !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' then return false; end if;
  _folder := split_part(_name, '/', 1)::uuid;
  return public.is_agency_manager(_folder) or public.can_edit_client(_folder);
exception when others then
  return false;
end $$;

-- Saves a project's own kit, by whoever may edit the project. null removes a logo.
create function public.save_project_brand_kit(
  _client uuid, _display_name text, _primary text, _accent text, _contact text, _footer text,
  _logo_light text, _logo_dark text
) returns void
language plpgsql security definer set search_path = '' as $$
declare _agency uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _display_name is null or btrim(_display_name) = '' or char_length(btrim(_display_name)) > 100
     or _primary is null or _primary !~ '^#[0-9a-fA-F]{6}$'
     or _accent is null or _accent !~ '^#[0-9a-fA-F]{6}$'
     or char_length(coalesce(_contact, '')) > 200 or char_length(coalesce(_footer, '')) > 300
     or (_logo_light is not null and (_logo_light !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' or split_part(_logo_light, '/', 1) <> _client::text))
     or (_logo_dark is not null and (_logo_dark !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$' or split_part(_logo_dark, '/', 1) <> _client::text)) then
    raise exception 'GP:invalid_input';
  end if;
  select c.agency_id into _agency from public.clients c where c.id = _client for key share;
  -- Deleted in the meantime.
  if not found then raise exception 'GP:not_allowed'; end if;
  insert into public.client_brand_kits (client_id, agency_id, display_name, primary_color, accent_color, contact_line, footer_text, logo_light, logo_dark, updated_by)
  values (_client, _agency, btrim(_display_name), lower(_primary), lower(_accent), coalesce(btrim(_contact), ''), coalesce(btrim(_footer), ''), _logo_light, _logo_dark, auth.uid())
  on conflict (client_id) do update set
    display_name = excluded.display_name, primary_color = excluded.primary_color, accent_color = excluded.accent_color,
    contact_line = excluded.contact_line, footer_text = excluded.footer_text,
    logo_light = excluded.logo_light, logo_dark = excluded.logo_dark,
    updated_by = excluded.updated_by, updated_at = now();
  perform private.log_audit(_agency, 'project.brand_kit_saved', 'client', _client::text);
end $$;
revoke execute on function public.save_project_brand_kit(uuid, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_project_brand_kit(uuid, text, text, text, text, text, text, text) to authenticated;

-- The setup has eight steps -----------------------------------------------------
-- Brand kit is the seventh and Review the eighth. A project that had reached Review keeps its number
-- and so opens at Brand kit.
alter table public.clients drop constraint clients_setup_step_check;
alter table public.clients alter column setup_step set default 8;
alter table public.clients add constraint clients_setup_step_check check (setup_step between 1 and 8);
update public.clients set setup_step = 8 where setup_completed_at is not null;

create or replace function public.save_setup_step(_client uuid, _step int) returns void
language plpgsql security definer set search_path = '' as $$
declare _c record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if _step is null or _step not between 1 and 8 then raise exception 'GP:invalid_input'; end if;
  select setup_step, setup_completed_at into _c from public.clients where id = _client for update;
  if _step > _c.setup_step + 1 then raise exception 'GP:invalid_input'; end if;
  if _c.setup_completed_at is null and _step > _c.setup_step then
    update public.clients set setup_step = _step where id = _client;
  end if;
end $$;

-- As in 20261223000200, and the project has a brand kit: its own or its agency's.
create or replace function public.complete_project_setup(_client uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _c record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  select agency_id, team, setup_completed_at into _c from public.clients where id = _client for update;
  if _c.setup_completed_at is not null then return; end if;
  if _c.team is null or not exists (select 1 from private.project_brand(_client))
     or exists (select 1 from unnest(private.setup_required_facts()) k
                where not exists (select 1 from public.client_facts f
                                  where f.client_id = _client and f.field = k and f.source <> 'missing')) then
    raise exception 'GP:setup_incomplete';
  end if;
  update public.clients set setup_completed_at = now(), setup_step = 8 where id = _client;
  perform private.log_audit(_c.agency_id, 'project.setup_completed', 'client', _client::text);
end $$;

-- What a client sees uses the project's kit ---------------------------------------
-- Each function is as in the migration named above it, but for the kit it reads.

-- 20261127000100
create or replace function public.create_share_link(
  _run uuid, _version int, _appendices boolean, _expires timestamptz, _override boolean
) returns text
language plpgsql security definer set search_path = '' as $$
declare _r record; _token text; _latest int; _id uuid;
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
  if _expires is not null and (_expires <= now() or _expires > now() + interval '366 days') then raise exception 'GP:invalid_input'; end if;
  if not exists (select 1 from private.project_brand(_r.client_id)) then raise exception 'GP:brand_kit_missing'; end if;
  _token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.share_links (run_id, agency_id, client_id, token, version, include_appendices, qa_override, expires_at, created_by)
  values (_run, _r.agency_id, _r.client_id, _token, _version, coalesce(_appendices, false), _r.qa_verdict <> 'pass', _expires, auth.uid())
  returning id into _id;
  perform private.log_audit(_r.agency_id, 'share.created', 'run', _run::text,
    jsonb_build_object('link', _id, 'version', _version, 'qa_override', _r.qa_verdict <> 'pass', 'appendices', coalesce(_appendices, false)));
  if _r.qa_verdict <> 'pass' then
    perform private.log_audit(_r.agency_id, 'share.qa_override', 'run', _run::text, jsonb_build_object('link', _id, 'qa_verdict', _r.qa_verdict));
  end if;
  return _token;
end $$;

-- 20261225000100
create or replace function public.get_shared_report(_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _l record; _r record; _v record; _k record; _client text; _type record; _narr text; _data jsonb; _apx jsonb := '[]'::jsonb; _check jsonb;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into _l from public.share_links l
   where l.token = _token and l.revoked_at is null and (l.expires_at is null or l.expires_at > now());
  if not found then return null; end if;
  select r.id, r.client_id, r.type_key, r.language, r.finished_at, r.created_at, r.result, r.account_check_visible into _r from public.runs r where r.id = _l.run_id;
  if not found or _r.result is null then return null; end if;
  select * into _k from private.project_brand(_l.client_id);
  if not found then return null; end if;
  select c.name into _client from public.clients c where c.id = _r.client_id;
  select t.name_en, t.name_ar into _type from public.deliverable_types t where t.key = _r.type_key;
  if _l.version = 1 then
    _narr := _r.result ->> 'narrative';
    _data := _r.result -> 'data';
  else
    select v.narrative, v.data into _v from public.report_versions v where v.run_id = _l.run_id and v.version = _l.version;
    if not found then return null; end if;
    _narr := _v.narrative;
    _data := _v.data;
  end if;
  if _l.include_appendices then
    select coalesce(jsonb_agg(jsonb_build_object('agent',
             case when s.step_key like 'combine:%' then substr(s.step_key, 9) || '_manager' else substr(s.step_key, 6) end, 'narrative', s.narrative) order by s.step_key), '[]'::jsonb)
      into _apx from public.run_steps s
     where s.run_id = _l.run_id and (s.step_key like 'combine:%' or s.step_key like 'spec:%') and s.status = 'completed' and s.narrative is not null;
  end if;
  if _r.account_check_visible then
    -- Rule 21: only what the section shows, built here key by key. The step's tools, dropped count, missing
    -- list, post ids and reason never leave the database.
    select jsonb_build_object(
             'status', s.data -> 'status', 'platform', s.data -> 'platform', 'handle', s.data -> 'handle',
             'readAt', s.data -> 'readAt', 'summary', s.data -> 'summary',
             'findings', coalesce((select jsonb_agg(jsonb_build_object('text', f.v -> 'text') order by f.n)
                                     from jsonb_array_elements(case when jsonb_typeof(s.data -> 'findings') = 'array' then s.data -> 'findings' else '[]'::jsonb end)
                                          with ordinality as f(v, n)), '[]'::jsonb),
             'postsPerWeek', s.data -> 'postsPerWeek',
             'formats', coalesce((select jsonb_agg(jsonb_build_object('format', g.v -> 'format', 'posts', g.v -> 'posts', 'medianEngagement', g.v -> 'medianEngagement') order by g.n)
                                    from jsonb_array_elements(case when jsonb_typeof(s.data -> 'formats') = 'array' then s.data -> 'formats' else '[]'::jsonb end)
                                         with ordinality as g(v, n)), '[]'::jsonb))
      into _check from public.run_steps s
     where s.run_id = _l.run_id and s.step_key = 'check:account' and s.status = 'completed' and s.data ->> 'status' = 'checked';
  end if;
  update public.share_links set last_opened_at = now(), open_count = open_count + 1 where id = _l.id;
  return jsonb_build_object(
    'brand', jsonb_build_object('display_name', _k.display_name, 'primary_color', _k.primary_color, 'accent_color', _k.accent_color,
      'contact_line', _k.contact_line, 'footer_text', _k.footer_text, 'logo_light', _k.logo_light),
    'client_name', _client,
    'type', jsonb_build_object('en', coalesce(_type.name_en, _r.type_key), 'ar', coalesce(_type.name_ar, _r.type_key)),
    'language', _r.language,
    'date', coalesce(_r.finished_at, _r.created_at),
    'narrative', _narr,
    'data', _data,
    'appendices', _apx,
    'account_check', _check
  );
end $$;

-- 20261128000100
create or replace function public.request_pdf_export(_run uuid, _version int, _appendices boolean, _override boolean) returns uuid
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
  if not exists (select 1 from private.project_brand(_r.client_id)) then raise exception 'GP:brand_kit_missing'; end if;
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

-- 20261215000100
create or replace function public.authorize_report_download(_run uuid, _version int, _format text, _appendices boolean, _override boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _latest int; _meta jsonb;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.result, r.qa_verdict into _r from public.runs r where r.id = _run;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _format is null or _format not in ('pptx', 'xlsx', 'docx', 'ics') then raise exception 'GP:invalid_input'; end if;
  if _r.result is null or _r.qa_verdict is null then raise exception 'GP:invalid_input'; end if;
  if _r.qa_verdict = 'blocked' then raise exception 'GP:share_blocked'; end if;
  if _r.qa_verdict <> 'pass' and coalesce(_override, false) is not true then raise exception 'GP:share_needs_override'; end if;
  select coalesce(max(version), 1) into _latest from public.report_versions where run_id = _run;
  if _version is null or _version < 1 or _version > _latest then raise exception 'GP:invalid_input'; end if;
  if _format = 'pptx' and not exists (select 1 from private.project_brand(_r.client_id)) then
    raise exception 'GP:brand_kit_missing';
  end if;
  _meta := jsonb_build_object('format', _format, 'version', _version, 'qa_override', _r.qa_verdict <> 'pass', 'appendices', coalesce(_appendices, false));
  perform private.log_audit(_r.agency_id, 'report.downloaded', 'run', _run::text, _meta);
  if _r.qa_verdict <> 'pass' then
    perform private.log_audit(_r.agency_id, 'report.qa_override', 'run', _run::text, jsonb_build_object('format', _format, 'qa_verdict', _r.qa_verdict));
  end if;
end $$;

-- 20261222000500
create or replace function public.create_approval_link(_contact uuid, _posts uuid[], _bases int[]) returns uuid
language plpgsql security definer set search_path = '' as $$
declare _client uuid; _k public.client_contacts; _p public.posts; _link uuid; _rows int; _place int := 0; _post uuid;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select k.client_id into _client from public.client_contacts k where k.id = _contact;
  if not found or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  perform 1 from public.clients c where c.id = _client for key share;
  select * into _k from public.client_contacts k where k.id = _contact for key share;
  -- Deleted in the meantime, alone or with its client.
  if not found then raise exception 'GP:not_allowed'; end if;
  if coalesce(cardinality(_posts), 0) not between 1 and 60
     or cardinality(_bases) is distinct from cardinality(_posts)
     or (select count(distinct x) from unnest(_posts) x) <> cardinality(_posts) then
    raise exception 'GP:invalid_input';
  end if;
  if not exists (select 1 from private.project_brand(_k.client_id)) then raise exception 'GP:brand_kit_missing'; end if;
  -- Checked before the lock, which takes any post it is given; a post never changes client.
  select count(*) into _rows from public.posts p where p.id = any (_posts) and p.client_id = _k.client_id;
  if _rows <> cardinality(_posts) then raise exception 'GP:invalid_input'; end if;
  perform private.lock_client_work(_k.client_id, _posts);
  _rows := 0;
  for _p in select * from public.posts p where p.id = any (_posts) order by p.id loop
    if _p.edit_version is distinct from _bases[array_position(_posts, _p.id)] then raise exception 'GP:post_conflict'; end if;
    perform private.check_sendable(_p);
    _rows := _rows + 1;
  end loop;
  -- One was deleted in the meantime.
  if _rows <> cardinality(_posts) then raise exception 'GP:invalid_input'; end if;

  insert into public.approval_links (agency_id, client_id, contact_id, contact_name, language, token, expires_at, preview_status, created_by)
  values (_k.agency_id, _k.client_id, _k.id, _k.name, _k.language,
          replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), now() + interval '14 days', 'queued', auth.uid())
  returning id into _link;
  foreach _post in array _posts loop
    _place := _place + 1;
    insert into public.approval_items (agency_id, client_id, link_id, post_id, revision_id, position)
    values (_k.agency_id, _k.client_id, _link, _post, private.new_revision(_post, 'with_client'), _place);
  end loop;
  if not exists (select 1 from private.link_files(_link)) then
    update public.approval_links set preview_status = 'ready' where id = _link;
  end if;
  perform private.log_audit(_k.agency_id, 'approval.sent', 'approval_link', _link::text,
    jsonb_build_object('contact', _k.name, 'posts', to_jsonb(_posts)));
  return _link;
end $$;

-- 20261222000700
create or replace function public.get_approval_page(_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare _l public.approval_links; _k record; _items jsonb := '[]'::jsonb;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into _l from public.approval_links l where l.token = _token;
  if not found or not private.link_is_live(_l) then return null; end if;
  select * into _k from private.project_brand(_l.client_id);
  if not found then return null; end if;
  if _l.preview_status = 'ready' then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', i.id,
        'channel', p.channel,
        'language', p.language,
        'content', r.content - array['category', 'pillar', 'visual_direction', 'aspect_ratio', 'image_prompt'],
        'scheduled_on', r.scheduled_on,
        'scheduled_time', r.scheduled_time,
        'files', (
          select coalesce(jsonb_agg(jsonb_build_object(
              'id', f.value ->> 'id', 'kind', f.value ->> 'kind', 'name', f.value ->> 'name', 'mime', f.value ->> 'mime',
              'url', case f.value ->> 'kind' when 'link' then f.value ->> 'url' else v.signed_path end) order by f.place), '[]'::jsonb)
            from jsonb_array_elements(r.files) with ordinality f(value, place)
            left join public.approval_previews v on v.link_id = _l.id and v.file_id = (f.value ->> 'id')::uuid),
        'decision', i.decision,
        'note', case when i.decided_via = 'link' then i.note end) order by i.position), '[]'::jsonb)
      into _items
      from public.approval_items i
      join public.post_revisions r on r.id = i.revision_id
      join public.posts p on p.id = i.post_id
     where i.link_id = _l.id;
  end if;
  return jsonb_build_object(
    'brand', jsonb_build_object('display_name', _k.display_name, 'primary_color', _k.primary_color, 'accent_color', _k.accent_color,
      'contact_line', _k.contact_line, 'footer_text', _k.footer_text, 'logo_light', _k.logo_light),
    'client_name', (select c.name from public.clients c where c.id = _l.client_id),
    'contact_name', _l.contact_name,
    'language', _l.language,
    'time_zone', coalesce((select a.time_zone from public.agencies a where a.id = _l.agency_id), 'UTC'),
    'preparing', _l.preview_status <> 'ready',
    'team', public.is_agency_member(_l.agency_id) or public.can_access_client(_l.client_id),
    'items', _items
  );
end $$;

-- As in 20261228000100, and the logos of deleted projects and agencies: only a folder whose id is
-- neither, so the logo of one that exists is never taken.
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
         and not exists (select 1 from public.clients c where c.id::text = split_part(o.name, '/', 1))
         and not exists (select 1 from public.agencies a where a.id::text = split_part(o.name, '/', 1))
       when split_part(o.name, '/', 2) ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
         then not exists (select 1 from public.clients c where c.id = split_part(o.name, '/', 2)::uuid)
       else false
     end
   order by o.created_at, o.name
   limit least(greatest(coalesce(_limit, 0), 0), 1000)
$$;
