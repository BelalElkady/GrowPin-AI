-- M5b: share links. A strategist shares one version of a finished report through a hard-to-guess
-- link. Visitors need no account: get_shared_report(token) is the only door, and it returns just
-- the report, the agency brand and the client's name. It never returns QA findings, cost, step
-- internals or other reports.

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs on delete cascade,
  agency_id uuid not null references public.agencies on delete cascade,
  client_id uuid not null references public.clients on delete cascade,
  token text not null unique check (char_length(token) = 64),
  version int not null check (version >= 1),
  include_appendices boolean not null default false,
  qa_override boolean not null default false,
  expires_at timestamptz,
  revoked_at timestamptz,
  last_opened_at timestamptz,
  open_count int not null default 0,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);
create index share_links_run_idx on public.share_links (run_id, created_at desc);

alter table public.share_links enable row level security;
-- The token is a secret: only people who may edit the client can read their links.
create policy share_links_select on public.share_links for select to authenticated
  using (public.can_edit_client(client_id));
grant select on public.share_links to authenticated;

create function public.create_share_link(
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
  if not exists (select 1 from public.brand_kits k where k.agency_id = _r.agency_id) then raise exception 'GP:brand_kit_missing'; end if;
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

create function public.revoke_share_link(_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare _l record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select l.id, l.agency_id, l.client_id, l.run_id into _l from public.share_links l where l.id = _id for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_l.client_id) then raise exception 'GP:not_allowed'; end if;
  update public.share_links set revoked_at = now() where id = _id and revoked_at is null;
  perform private.log_audit(_l.agency_id, 'share.revoked', 'run', _l.run_id::text, jsonb_build_object('link', _id));
end $$;

-- The one public door. Unknown, revoked and expired tokens all return null, so a visitor cannot
-- tell them apart. Opening a link records the time and a count.
create function public.get_shared_report(_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare _l record; _r record; _v record; _k record; _client text; _type record; _narr text; _data jsonb; _apx jsonb := '[]'::jsonb;
begin
  if _token is null or _token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into _l from public.share_links l
   where l.token = _token and l.revoked_at is null and (l.expires_at is null or l.expires_at > now());
  if not found then return null; end if;
  select r.id, r.client_id, r.type_key, r.language, r.finished_at, r.created_at, r.result into _r from public.runs r where r.id = _l.run_id;
  if not found or _r.result is null then return null; end if;
  select * into _k from public.brand_kits k where k.agency_id = _l.agency_id;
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
    select coalesce(jsonb_agg(jsonb_build_object('agent', substr(s.step_key, 6), 'narrative', s.narrative) order by s.step_key), '[]'::jsonb)
      into _apx from public.run_steps s
     where s.run_id = _l.run_id and s.step_key like 'spec:%' and s.status = 'completed' and s.narrative is not null;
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
    'appendices', _apx
  );
end $$;

revoke execute on function public.create_share_link(uuid, int, boolean, timestamptz, boolean), public.revoke_share_link(uuid), public.get_shared_report(text) from public, anon;
grant execute on function public.create_share_link(uuid, int, boolean, timestamptz, boolean), public.revoke_share_link(uuid) to authenticated;
grant execute on function public.get_shared_report(text) to anon, authenticated;
