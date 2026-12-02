-- A content calendar is started with required answers (platforms, length, posts a week, language)
-- and switches for the parts that cost more. Only what was chosen is produced.

alter table public.runs add column options jsonb check (options is null or type_key = 'content_calendar');

-- Keep in step with calendarOptions in src/lib/reports/calendar-options.ts.
create function private.valid_calendar_options(_o jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare _k text;
begin
  if _o is null or jsonb_typeof(_o) <> 'object' then return false; end if;
  if (select array_agg(k order by k collate "C") from jsonb_object_keys(_o) k) is distinct from
     array['designer_notes', 'image_prompts', 'language', 'length', 'per_week', 'platforms', 'review', 'summary'] then
    return false;
  end if;
  if jsonb_typeof(_o -> 'platforms') <> 'array' then return false; end if;
  if jsonb_array_length(_o -> 'platforms') not between 1 and 2
     or exists (select 1 from jsonb_array_elements(_o -> 'platforms') p where p not in ('"instagram_facebook"'::jsonb, '"linkedin"'::jsonb))
     or (select count(distinct p) from jsonb_array_elements(_o -> 'platforms') p) <> jsonb_array_length(_o -> 'platforms') then
    return false;
  end if;
  if coalesce(_o ->> 'length', '') not in ('2w', '1m', '3m')
     or (_o -> 'per_week') not in ('2'::jsonb, '3'::jsonb, '4'::jsonb)
     or coalesce(_o ->> 'language', '') not in ('ar', 'en', 'both') then
    return false;
  end if;
  foreach _k in array array['designer_notes', 'image_prompts', 'review', 'summary'] loop
    if jsonb_typeof(_o -> _k) <> 'boolean' then return false; end if;
  end loop;
  return true;
end $$;

-- Starting a run: as before, plus the calendar's answers. The old five-argument call still works.
drop function public.start_run(uuid, text, text, text, text[]);
create function public.start_run(_client uuid, _type text, _language text, _brief text, _requested text[], _options jsonb default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare _agency uuid; _id uuid; _req text[] := coalesce(_requested, '{}');
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  if _client is null or not public.can_edit_client(_client) then raise exception 'GP:not_allowed'; end if;
  if not exists (select 1 from public.deliverable_types t where t.key = _type and t.active)
     or _language is null or _language not in ('en', 'ar')
     or char_length(coalesce(_brief, '')) > 8000
     or cardinality(_req) > 10
     or exists (select 1 from unnest(_req) r
                where not exists (select 1 from public.agents a where a.key = r and a.kind = 'specialist' and a.active))
     or (_options is not null and (_type <> 'content_calendar' or not private.valid_calendar_options(_options))) then
    raise exception 'GP:invalid_input';
  end if;
  select c.agency_id into _agency from public.clients c where c.id = _client;
  insert into public.runs (agency_id, client_id, type_key, language, brief, requested_agents, options, cost_ceiling_usd, created_by)
  values (_agency, _client, _type, _language, coalesce(_brief, ''),
    array(select distinct r from unnest(_req) r order by r), _options, private.default_run_cost_ceiling_usd(), auth.uid())
  returning id into _id;
  perform private.log_audit(_agency, 'run.started', 'run', _id::text,
    jsonb_build_object('client_id', _client, 'type', _type, 'language', _language, 'options', _options));
  return _id;
end $$;
revoke execute on function public.start_run(uuid, text, text, text, text[], jsonb) from public, anon;
grant execute on function public.start_run(uuid, text, text, text, text[], jsonb) to authenticated;

-- A finished run never changes status again. Completed requires a QA pass and a completed review,
-- or, only for a run started with the check switched off, the verdict "not_checked". Every step
-- must be completed (or skipped with a reason), so an honest refusal can never become a Pass.
create or replace function private.runs_status_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status is distinct from old.status then
    if private.run_is_finished(old.status)
       and not (new.status = 'queued' and coalesce(current_setting('growpin.retrying', true), '') = 'on') then
      raise exception 'GP:invalid_input';
    end if;
    if new.status = 'completed' then
      if not (new.qa_verdict is not distinct from 'not_checked' and new.options ->> 'review' is not distinct from 'false') then
        if new.qa_verdict is distinct from 'pass' then raise exception 'GP:invalid_input'; end if;
        if not exists (select 1 from public.run_steps s where s.run_id = new.id and s.agent_key = 'qa_reviewer' and s.status = 'completed') then
          raise exception 'GP:invalid_input';
        end if;
      end if;
      if exists (select 1 from public.run_steps s where s.run_id = new.id
                 and not (s.status = 'completed' or (s.status = 'skipped' and s.skip_reason is not null))) then
        raise exception 'GP:invalid_input';
      end if;
    end if;
    new.pauses := 0;
    new.crashes := 0;
  end if;
  new.updated_at := now();
  return new;
end $$;
