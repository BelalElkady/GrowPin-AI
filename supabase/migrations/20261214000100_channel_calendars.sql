-- A content calendar is made for one channel (Instagram, Facebook, LinkedIn, TikTok, Snapchat, X,
-- YouTube or a blog) and written in that channel's shape. Blogs are whole articles, written by a new
-- article writer, one a step, and download as a Word document.

-- The answers ------------------------------------------------------------------
-- Keep in step with calendarOptions in src/lib/reports/calendar-options.ts. The old shape (platforms)
-- is refused: it is only read, for runs started before this.
create or replace function private.valid_calendar_options(_o jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare _k text; _blog boolean;
begin
  if _o is null or jsonb_typeof(_o) <> 'object' then return false; end if;
  if (select array_agg(k order by k collate "C") from jsonb_object_keys(_o) k) is distinct from
     array['article_length', 'audience', 'channel', 'designer_notes', 'image_prompts', 'language', 'length', 'per_week', 'review', 'summary'] then
    return false;
  end if;
  if coalesce(_o ->> 'channel', '') not in ('instagram', 'facebook', 'linkedin', 'tiktok', 'snapchat', 'x', 'youtube', 'blog')
     or jsonb_typeof(_o -> 'audience') <> 'string' or char_length(_o ->> 'audience') > 500
     or coalesce(_o ->> 'length', '') not in ('2w', '1m', '3m')
     or coalesce(_o ->> 'language', '') not in ('ar', 'en', 'both')
     or (_o -> 'article_length') not in ('null'::jsonb, '"short"'::jsonb, '"long"'::jsonb) then
    return false;
  end if;
  foreach _k in array array['designer_notes', 'image_prompts', 'review', 'summary'] loop
    if jsonb_typeof(_o -> _k) <> 'boolean' then return false; end if;
  end loop;
  _blog := _o ->> 'channel' = 'blog';
  if _blog then
    return (_o -> 'per_week') in ('1'::jsonb, '2'::jsonb)
      and (_o -> 'article_length') <> 'null'::jsonb
      and (_o -> 'designer_notes') = 'false'::jsonb;
  end if;
  return (_o -> 'per_week') in ('2'::jsonb, '3'::jsonb, '4'::jsonb) and (_o -> 'article_length') = 'null'::jsonb;
end $$;

-- The cost ceiling -------------------------------------------------------------
-- Up to 48 long articles cost more than posts do: about 30 cents an article a language, with room for
-- the retries, and never less than any calendar.
create function private.blog_cost_ceiling_usd(_options jsonb) returns numeric
language sql immutable set search_path = '' as $$
  select case when _options ->> 'channel' = 'blog' then
    greatest(4::numeric,
      0.30
      * (case _options ->> 'length' when '2w' then 2 when '1m' then 4 else 12 end)
      * (_options ->> 'per_week')::numeric
      * (case when _options ->> 'language' = 'both' then 2 else 1 end))
    else 0::numeric end
$$;

create or replace function private.runs_type_ceiling() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.cost_ceiling_usd := greatest(new.cost_ceiling_usd, private.run_cost_ceiling_usd(new.type_key), private.blog_cost_ceiling_usd(new.options));
  return new;
end $$;

-- A re-run gets the same budget again. Otherwise as in 20261207000300_calendar_writer.sql.
create or replace function public.rerun_run_from(_run uuid, _step_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _agent text; _e record; _agents text[]; _grew boolean; _redo text[] := '{}'; _need text[] := '{}';
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.type_key, r.status, r.counts_toward_usage, r.plan, r.options into _r from public.runs r where r.id = _run for update;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if not private.run_is_finished(_r.status) then raise exception 'GP:invalid_input'; end if;
  if _step_key is null or _step_key !~ '^(plan|spec:[a-z0-9_]+|calendar|consolidate|qa|consolidate_r1|qa_r1)$' then raise exception 'GP:invalid_input'; end if;
  -- A box that never started (a cancelled run) is a fine place to start from; a specialist must be in the plan.
  _agent := case when _step_key like 'spec:%' then substr(_step_key, 6) end;
  if _agent is not null
     and not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key = _step_key)
     and not exists (select 1 from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p where p ->> 'agent' = _agent) then
    raise exception 'GP:invalid_input';
  end if;
  if _step_key = 'calendar' and not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key like 'cal:%') then
    raise exception 'GP:invalid_input';
  end if;

  -- Every step before the chosen one must have finished successfully: the plan, the specialists it
  -- waits for (or, from the calendar on, all of them), the posts, and the earlier consolidation or QA.
  if _step_key <> 'plan' then
    _need := array['plan'];
    if _step_key like 'spec:%' then
      _agents := array[_agent];
      loop
        select coalesce(array_agg(distinct a), '{}') into _agents from (
          select unnest(_agents) as a
          union
          select jsonb_array_elements_text(p -> 'depends_on')
            from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p
           where p ->> 'agent' = any (_agents)
        ) x;
        select exists (select 1 from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p,
                              jsonb_array_elements_text(p -> 'depends_on') d
                        where p ->> 'agent' = any (_agents) and not (d = any (_agents))) into _grew;
        exit when not _grew;
      end loop;
      _need := _need || array(select 'spec:' || a from unnest(_agents) a where a <> _agent);
    else
      _need := _need || array(select 'spec:' || (p ->> 'agent') from jsonb_array_elements(coalesce(_r.plan -> 'steps', '[]'::jsonb)) p);
      if _step_key <> 'calendar' then
        _need := _need || array(select s.step_key from public.run_steps s where s.run_id = _run and s.step_key like 'cal:%');
      end if;
      if _step_key in ('qa', 'consolidate_r1', 'qa_r1') then _need := _need || array['consolidate']; end if;
      if _step_key in ('consolidate_r1', 'qa_r1') then _need := _need || array['qa']; end if;
      if _step_key = 'qa_r1' then _need := _need || array['consolidate_r1']; end if;
    end if;
    if exists (select 1 from unnest(_need) k
                where not exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key = k and s.status = 'completed')) then
      raise exception 'GP:previous_step_incomplete';
    end if;
  end if;

  -- A run that was refunded counts again, within the plan.
  if not _r.counts_toward_usage then
    select * into _e from private.agency_entitlements(_r.agency_id);
    if _e.runs_used >= _e.runs_limit then raise exception 'GP:limit_runs'; end if;
    update private.run_usage set counts = true where run_id = _run;
  end if;

  -- Which steps run again.
  if _step_key = 'plan' then
    -- A new plan may use other agents: every step goes, except the plan itself, which restarts.
    _redo := array['plan'];
    delete from public.run_steps where run_id = _run and step_key <> 'plan';
  elsif _step_key like 'spec:%' then
    _agents := array[_agent];
    loop
      select coalesce(array_agg(distinct x.agent_key), '{}') into _agents from (
        select unnest(_agents) as agent_key
        union
        select s.agent_key from public.run_steps s where s.run_id = _run and s.step_key like 'spec:%' and s.depends_on && _agents
      ) x;
      select exists (select 1 from public.run_steps s where s.run_id = _run and s.step_key like 'spec:%'
                      and s.depends_on && _agents and not (s.agent_key = any (_agents))) into _grew;
      exit when not _grew;
    end loop;
    select coalesce(array_agg(s.step_key), '{}') into _redo from public.run_steps s
     where s.run_id = _run and ((s.step_key like 'spec:%' and s.agent_key = any (_agents)) or s.step_key in ('consolidate', 'qa'));
    -- The posts are written from the dates the specialists plan, and may be a different number.
    delete from public.run_steps where run_id = _run and (step_key in ('consolidate_r1', 'qa_r1') or step_key like 'cal:%');
  elsif _step_key = 'calendar' then
    select coalesce(array_agg(s.step_key), '{}') || array['qa'] into _redo from public.run_steps s
     where s.run_id = _run and s.step_key like 'cal:%';
    delete from public.run_steps where run_id = _run and step_key in ('consolidate_r1', 'qa_r1');
  elsif _step_key = 'consolidate' then
    _redo := array['consolidate', 'qa'];
    delete from public.run_steps where run_id = _run and step_key in ('consolidate_r1', 'qa_r1');
  elsif _step_key = 'qa' then
    _redo := array['qa'];
    delete from public.run_steps where run_id = _run and step_key in ('consolidate_r1', 'qa_r1');
  elsif _step_key = 'consolidate_r1' then
    _redo := array['consolidate_r1', 'qa_r1'];
  else
    _redo := array['qa_r1'];
  end if;

  update public.run_steps s
     set status = 'queued', attempt = 0, error_code = null, finished_at = null, narrative = null, data = null, skip_reason = null
   where s.run_id = _run and s.step_key = any (_redo);

  perform set_config('growpin.retrying', 'on', true);
  update public.runs r
     set status = 'queued', error_code = null, finished_at = null, result = null, qa_verdict = null, counts_toward_usage = true,
         not_before = null, lease_until = null, lease_token = null,
         plan = case when _step_key = 'plan' then null else r.plan end,
         questions = case when _step_key = 'plan' then null else r.questions end,
         answers = case when _step_key = 'plan' then null else r.answers end,
         context_snapshot = case when _step_key = 'plan' then null else r.context_snapshot end,
         revision_count = case when _step_key in ('consolidate_r1', 'qa_r1') then r.revision_count else 0 end,
         -- Each re-run gets a fresh budget on top of what the run has already spent.
         cost_ceiling_usd = greatest(r.cost_ceiling_usd,
           (select coalesce(sum(cost_usd), 0) from public.run_steps where run_id = _run)
             + greatest(private.run_cost_ceiling_usd(_r.type_key), private.blog_cost_ceiling_usd(_r.options)))
   where r.id = _run;
  perform set_config('growpin.retrying', 'off', true);
  perform private.log_audit(_r.agency_id, 'run.rerun', 'run', _run::text, jsonb_build_object('from', _step_key));
end $$;

-- The article writer ------------------------------------------------------------
do $seed$
declare _body constant text := $b$ROLE: Article writer. You turn one planned entry of a content calendar into a finished blog article the client can publish without further editing.

Your craft:
- Follow the CHANNEL GUIDE and the ARTICLE section of the input: the audience, the tone, the parts, the length and the language.
- Title: says what the reader gets, contains the focus keyword, and is not clickbait.
- Meta description: the promise of the article in one or two sentences, for the search result.
- Slug: short lowercase Latin words joined by hyphens.
- Focus keyword: the one phrase a reader in this market would search for.
- Body: in Markdown. An opening paragraph that names the reader's problem and uses the focus keyword, then sections with '## ' headings ('### ' where it helps), short paragraphs and lists, and a closing call to action. Do not repeat the title in the body.
- Each article has its own angle; check the whole plan so that no two repeat each other.
- When the article is in Arabic, write it natively in the client market's register, never translated from English; keep the technical terms the market says in English.
- Write for a person first: one idea a paragraph, concrete examples, plain words, and no filler to reach the length.
- Keep to the content calendar: the idea, pillar and category of the entry you are given decide what the article is for. An article that engages teaches something useful; one that asks for a lead ends by saying what the reader gets when they get in touch.
- Ground every claim in the client's real offer and facts. Never invent testimonials, client names, results, statistics, prices or offers; a story told as an example is clearly general.$b$;
begin
  insert into public.agents (key, kind, name_en, name_ar, description_en, description_ar, model, max_tokens, temperature, active, active_version, sort_order)
  select 'article_writer', 'calendar', 'Article Writer', 'كاتب المقالات',
         'Writes each article of a blog calendar, search-ready.',
         'يكتب كل مقال في تقويم المدونة جاهزًا لمحركات البحث.',
         a.model, 8000, 0.60, true, 1, (select max(sort_order) + 1 from public.agents)
    from public.agents a where a.key = 'content_social';
  insert into public.prompt_versions (agent_key, version, body, note) values ('article_writer', 1, _body, 'Initial version');
end
$seed$;

-- Following the channel's guide --------------------------------------------------
-- Appended to the ACTIVE prompts as new versions, so admin edits are kept.
do $migration$
declare
  _marker constant text := '--- CHANNEL v1 ---';
  _key text;
  _rule text;
  _body text;
  _v int;
begin
  for _key, _rule in values
    ('calendar_writer', 'When a CHANNEL GUIDE is given, it decides the audience, tone, formats and parts of each post; where it differs from the craft above, follow the guide.'),
    ('content_social', 'When a CHANNEL GUIDE is given, choose formats only from its list and write each topic for its audience.'),
    ('qa_reviewer', 'When a CHANNEL GUIDE is given, judge each post against its audience, tone, parts and limits.')
  loop
    select pv.body into _body from public.agents a
      join public.prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
     where a.key = _key;
    if _body is null or position(_marker in _body) > 0 then continue; end if;
    select coalesce(max(version), 0) + 1 into _v from public.prompt_versions where agent_key = _key;
    insert into public.prompt_versions (agent_key, version, body, note)
    values (_key, _v, _body || e'\n\n' || _marker || e'\n' || _rule, 'Follow the chosen channel''s guide');
    update public.agents set active_version = _v, updated_at = now() where key = _key;
  end loop;
end
$migration$;

-- Word downloads -----------------------------------------------------------------
create or replace function public.authorize_report_download(_run uuid, _version int, _format text, _appendices boolean, _override boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _latest int; _meta jsonb;
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.result, r.qa_verdict into _r from public.runs r where r.id = _run;
  if not found then raise exception 'GP:not_found'; end if;
  if not public.can_edit_client(_r.client_id) then raise exception 'GP:not_allowed'; end if;
  if _format is null or _format not in ('pptx', 'xlsx', 'docx') then raise exception 'GP:invalid_input'; end if;
  if _r.result is null or _r.qa_verdict is null then raise exception 'GP:invalid_input'; end if;
  if _r.qa_verdict = 'blocked' then raise exception 'GP:share_blocked'; end if;
  if _r.qa_verdict <> 'pass' and coalesce(_override, false) is not true then raise exception 'GP:share_needs_override'; end if;
  select coalesce(max(version), 1) into _latest from public.report_versions where run_id = _run;
  if _version is null or _version < 1 or _version > _latest then raise exception 'GP:invalid_input'; end if;
  if _format = 'pptx' and not exists (select 1 from public.brand_kits k where k.agency_id = _r.agency_id) then
    raise exception 'GP:brand_kit_missing';
  end if;
  _meta := jsonb_build_object('format', _format, 'version', _version, 'qa_override', _r.qa_verdict <> 'pass', 'appendices', coalesce(_appendices, false));
  perform private.log_audit(_r.agency_id, 'report.downloaded', 'run', _run::text, _meta);
  if _r.qa_verdict <> 'pass' then
    perform private.log_audit(_r.agency_id, 'report.qa_override', 'run', _run::text, jsonb_build_object('format', _format, 'qa_verdict', _r.qa_verdict));
  end if;
end $$;
