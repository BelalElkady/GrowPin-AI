-- The account check in the report. The agency sees it on its own report always; the client's shared page
-- shows it only when the agency ticked the box for that run, and only a check that found something (a
-- skipped check is the agency's business, never the client's).

alter table public.runs add column account_check_visible boolean not null default false;

create function public.set_account_check_visibility(_run uuid, _visible boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _run is null or _visible is null then raise exception 'GP:invalid_input'; end if;
  select r.id, r.agency_id, r.client_id into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  update public.runs set account_check_visible = _visible where id = _run;
  perform private.log_audit(_r.agency_id, 'report.account_check_shown', 'run', _run::text, jsonb_build_object('visible', _visible));
end $$;

revoke execute on function public.set_account_check_visibility(uuid, boolean) from public, anon;
grant execute on function public.set_account_check_visibility(uuid, boolean) to authenticated;

-- get_shared_report: the body of 20261127000100_share_links.sql (no later migration changed it), with
-- 'account_check' added.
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
