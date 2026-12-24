-- A content calendar that passes its quality check goes to the Content board as drafts by itself, once.
-- One that did not pass, or was not checked, waits for a person to press the button, as before.

-- The calendar (runs.calendar_version) the worker has already dealt with, so a new summary or a new check
-- of the same calendar never brings back posts someone has deleted.
alter table public.runs add column calendar_sent_version int;

-- Makes draft posts of the chosen entries of a calendar. Its callers have checked who may and whether
-- the calendar is one that can become posts. Returns how many were added.
create function private.make_calendar_posts(_r public.runs, _calendar jsonb, _positions int[], _by uuid) returns int
language plpgsql set search_path = '' as $$
declare _language text; _entry jsonb; _channel text; _content jsonb; _pos int; _rows int; _count int := 0;
begin
  _language := _r.options ->> 'language';

  for _pos in select distinct p from unnest(_positions) p order by p loop
    _entry := _calendar -> (_pos - 1);
    _channel := _entry ->> 'channel_key';
    -- Only the parts a post has, and only those that say something.
    select coalesce(jsonb_object_agg(e.key, e.value), '{}') into _content
      from jsonb_each(_entry) e
     where jsonb_typeof(e.value) = 'string' and e.value #>> '{}' ~ '\S'
       and private.valid_post_content(_channel, jsonb_build_object(e.key, e.value));
    if not private.valid_post_content(_channel, _content) or not isfinite((_entry ->> 'date')::date) then raise exception 'GP:invalid_input'; end if;
    insert into public.posts (agency_id, client_id, channel, language, content, scheduled_on, source_run_id, source_calendar_version, source_position, created_by)
    values (_r.agency_id, _r.client_id, _channel, _language, _content, (_entry ->> 'date')::date, _r.id, _r.calendar_version, _pos, _by)
    on conflict (source_run_id, source_calendar_version, source_position) where source_run_id is not null do nothing;
    get diagnostics _rows = row_count;
    _count := _count + _rows;
  end loop;
  if _count > 0 then
    perform private.log_audit(_r.agency_id, 'post.added_from_calendar', 'run', _r.id::text,
      jsonb_build_object('count', _count, 'calendar_version', _r.calendar_version));
  end if;
  return _count;
end $$;
revoke execute on function private.make_calendar_posts(public.runs, jsonb, int[], uuid) from public, anon, authenticated;

-- As in 20261222000500, on top of the function above.
create or replace function public.add_calendar_posts(_run uuid, _version int, _positions int[], _override boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare _r public.runs; _calendar jsonb; _count int;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.* into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _version is distinct from _r.calendar_version then raise exception 'GP:report_conflict'; end if;
  if _r.result is null or _r.qa_verdict is null then raise exception 'GP:invalid_input'; end if;
  if _r.qa_verdict = 'blocked' then raise exception 'GP:share_blocked'; end if;
  if _r.qa_verdict <> 'pass' and coalesce(_override, false) is not true then raise exception 'GP:share_needs_override'; end if;

  -- The consolidator's whole answer is saved under "data"; older results hold the calendar one level up.
  _calendar := coalesce(_r.result #> '{data,data,calendar}', _r.result #> '{data,calendar}');
  if jsonb_typeof(_calendar) is distinct from 'array' then raise exception 'GP:invalid_input'; end if;
  if coalesce(cardinality(_positions), 0) = 0
     or exists (select 1 from unnest(_positions) p where p is null or p < 1 or p > jsonb_array_length(_calendar))
  then raise exception 'GP:invalid_input'; end if;
  -- Calendars made before channels mix several platforms, which a post cannot.
  if exists (select 1 from jsonb_array_elements(_calendar) e where not private.valid_post_content(e ->> 'channel_key', '{}')) then
    raise exception 'GP:calendar_mixed';
  end if;

  _count := private.make_calendar_posts(_r, _calendar, _positions, auth.uid());
  if _count > 0 and _r.qa_verdict <> 'pass' then
    perform private.log_audit(_r.agency_id, 'post.qa_override', 'run', _run::text, jsonb_build_object('qa_verdict', _r.qa_verdict));
  end if;
  return _count;
end $$;

-- Called by the worker when a calendar run finishes. Does nothing unless the calendar passed, can become
-- posts, and nobody has chosen posts from it already.
create function public.worker_send_calendar(_run uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare _r public.runs; _calendar jsonb;
begin
  select r.* into _r from public.runs r where r.id = _run for update;
  if not found or _r.type_key <> 'content_calendar' or _r.status <> 'completed' or _r.qa_verdict is distinct from 'pass'
     or _r.calendar_sent_version is not distinct from _r.calendar_version then
    return 0;
  end if;
  _calendar := _r.result #> '{data,data,calendar}';
  if jsonb_typeof(_calendar) is distinct from 'array' or jsonb_array_length(_calendar) = 0
     or exists (select 1 from jsonb_array_elements(_calendar) e where not private.valid_post_content(e ->> 'channel_key', '{}')) then
    return 0;
  end if;
  update public.runs set calendar_sent_version = calendar_version where id = _run;
  if exists (select 1 from public.posts p where p.source_run_id = _run and p.source_calendar_version = _r.calendar_version) then
    return 0;
  end if;
  return private.make_calendar_posts(_r, _calendar, array(select generate_series(1, jsonb_array_length(_calendar))), _r.created_by);
end $$;
revoke execute on function public.worker_send_calendar(uuid) from public, anon, authenticated;
grant execute on function public.worker_send_calendar(uuid) to service_role;
