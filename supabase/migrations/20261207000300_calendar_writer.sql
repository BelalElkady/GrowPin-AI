-- Content calendars were a list of dates with a topic each. They are now finished posts, in the shape
-- of the planning sheet agencies work from: on-screen text and captions in Arabic and English for
-- both Instagram/Facebook and LinkedIn, CTA, hashtags, lead capture, design direction, image prompt.
-- The content specialist plans the dates; the new calendar writer writes the posts a few at a time
-- (step keys cal:1, cal:2, ...).

-- The writer ------------------------------------------------------------------
-- It starts on the content specialist's model; quality is chosen in the admin panel like any agent's.
do $seed$
declare _body constant text := $b$ROLE: Social content writer. You turn a planned content calendar into finished posts a social media manager can publish and a designer can produce without further questions.

Your craft:
- Idea: one sentence saying what this post does and for whom. No two posts in the calendar share an idea; check the whole plan.
- Pillar: a short name (for example Myth-Busting, Service Spotlight, Quick Tip Carousel, Definition, Real Story). Reuse the same names across the calendar.
- Format: the Instagram/Facebook format and the LinkedIn format, for example "Reel (IG/FB) + LinkedIn carousel".
- On-screen text: the short hook burned into the image or video, separate from the caption, 5 to 10 words.
- Instagram and Facebook captions: two to four sentences, direct and story-led, speaking to one reader, ending with the invitation to act. At most one emoji.
- LinkedIn captions: a more formal business register, three to five sentences, opening with an observation the reader recognises.
- Arabic is written natively in the client market's dialect, never translated word for word; keep the technical terms the market says in English.
- CTA: one action, the same for both languages.
- Hashtags: the brand's own hashtag first, then market and topic hashtags.
- Pinned comment: only for lead generation posts. Ask readers to comment one simple word so the team can follow up, and say what they get.
- Category: use the one suggested for each post unless the brief asks for a different mix; make the idea fit its category.
- Visual direction: for the designer: layout, composition, where the on-screen text sits, what each slide of a carousel shows, and how the brand colours are used. If the brand colours are not in the input, propose them and say they are a proposal.
- Image prompt: ready to paste into an image generator: subject, style, composition, colours and empty space for text. It never asks for text in the image.
- Aspect ratio: the one the format needs, for example "4:5 (feed) / 9:16 (Reel cover)".
- Ground every post in the client's real offer and facts. Never invent testimonials, client names, results, statistics, prices or offers; a story told as an example is clearly general.$b$;
begin
  insert into public.agents (key, kind, name_en, name_ar, description_en, description_ar, model, max_tokens, temperature, active, active_version, sort_order)
  select 'calendar_writer', 'calendar', 'Calendar Writer', 'كاتب التقويم',
         'Writes each post of a content calendar in Arabic and English, with design direction.',
         'يكتب كل منشور في تقويم المحتوى بالعربية والإنجليزية مع توجيه التصميم.',
         a.model, 12000, 0.60, true, 1, (select max(sort_order) + 1 from public.agents)
    from public.agents a where a.key = 'content_social';
  insert into public.prompt_versions (agent_key, version, body, note) values ('calendar_writer', 1, _body, 'Initial version');
end
$seed$;

-- The dates and the consolidation ---------------------------------------------
-- Appended to the ACTIVE prompt as a new version, so admin edits are kept (as the report standards were).
do $migration$
declare
  _marker constant text := '--- CONTENT CALENDAR v1 ---';
  _planner constant text := $b$

--- CONTENT CALENDAR v1 ---
When the deliverable is a content calendar, "calendar" is the plan of posts. Another writer writes the posts from it, so do not write captions.
- One entry per post; one post covers Instagram/Facebook and LinkedIn together. Set "channel" to "Instagram & Facebook + LinkedIn" unless the brief names other channels.
- Unless the brief says otherwise: three months starting with the month after TODAY, 12 posts a month (three a week, every two or three days), 36 posts in all, about 60% engagement and education and 40% lead generation.
- Give every entry its date, a format and a specific topic of at most 15 words. List all of them; never summarise or say "and so on".
- Keep the narrative short so the whole calendar fits.
$b$;
  _consolidator constant text := $b$

--- CONTENT CALENDAR v1 ---
When the deliverable is a content calendar, the posts are written separately and attached to the report. Return "calendar" as an empty list. Use the narrative to give the overview: the period, the number of posts, the content mix, the pillars, the cadence, the platforms and the language approach.
$b$;
  _key text;
  _body text;
  _v int;
begin
  for _key, _body in
    select a.key, pv.body
      from public.agents a
      join public.prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
     where a.key in ('content_social', 'director_consolidate')
  loop
    if position(_marker in _body) > 0 then continue; end if;
    select coalesce(max(version), 0) + 1 into _v from public.prompt_versions where agent_key = _key;
    insert into public.prompt_versions (agent_key, version, body, note)
    values (_key, _v, _body || case when _key = 'director_consolidate' then _consolidator else _planner end,
            'Content calendar: plan every post; the posts are written separately');
    update public.agents set active_version = _v, updated_at = now() where key = _key;
  end loop;
end
$migration$;

-- Writing dozens of posts costs more than a plan: calendar runs get a higher ceiling.
create function private.run_cost_ceiling_usd(_type text) returns numeric
language sql immutable set search_path = '' as $$
  select case when _type = 'content_calendar' then 4::numeric else private.default_run_cost_ceiling_usd() end
$$;

create function private.runs_type_ceiling() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.cost_ceiling_usd := greatest(new.cost_ceiling_usd, private.run_cost_ceiling_usd(new.type_key));
  return new;
end $$;
create trigger runs_type_ceiling before insert on public.runs for each row execute function private.runs_type_ceiling();

-- Running again from a box: the writer's batches are one box, "calendar". It follows the
-- specialists, so new dates mean new posts, and writing the posts again is followed by a new review.
create or replace function public.rerun_run_from(_run uuid, _step_key text) returns void
language plpgsql security definer set search_path = '' as $$
declare _r record; _agent text; _e record; _agents text[]; _grew boolean; _redo text[] := '{}'; _need text[] := '{}';
begin
  if auth.uid() is null then raise exception 'GP:not_authenticated'; end if;
  select r.id, r.agency_id, r.client_id, r.type_key, r.status, r.counts_toward_usage, r.plan into _r from public.runs r where r.id = _run for update;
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
           (select coalesce(sum(cost_usd), 0) from public.run_steps where run_id = _run) + private.run_cost_ceiling_usd(_r.type_key))
   where r.id = _run;
  perform set_config('growpin.retrying', 'off', true);
  perform private.log_audit(_r.agency_id, 'run.rerun', 'run', _run::text, jsonb_build_object('from', _step_key));
end $$;
