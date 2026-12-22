begin;
select plan(42);

create temp table fx as select
  tests.create_user('cp-owner@x.com') as owner_a,
  tests.create_user('cp-viewer@x.com') as viewer_a,
  tests.create_user('cp-other@x.com') as owner_b,
  '00000000-0000-0000-0000-000000034001'::uuid as agency_a,
  '00000000-0000-0000-0000-000000034002'::uuid as agency_b,
  '00000000-0000-0000-0000-00000034ca01'::uuid as client_a,
  '00000000-0000-0000-0000-00000034cc01'::uuid as run_social,
  '00000000-0000-0000-0000-00000034cc02'::uuid as run_checked,
  '00000000-0000-0000-0000-00000034cc03'::uuid as run_mixed,
  '00000000-0000-0000-0000-00000034cc04'::uuid as run_blog,
  '00000000-0000-0000-0000-00000034cc05'::uuid as run_flat;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'Sahel', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select client_a, viewer_a, agency_a from fx;

-- Three posts as a written channel calendar saves them: one whole, one with blank and unknown
-- parts, and one whose date was never written.
create temp table calendars(name text primary key, entries jsonb);
insert into calendars values
  ('social', '[
    {"date":"2027-01-03","channel":"Instagram","channel_key":"instagram","format":"Reel","topic":"One","category":"engagement","caption_en":"Hello","caption_ar":"أهلا","cta":"Book"},
    {"date":"2027-01-06","channel":"Instagram","channel_key":"instagram","format":"Post","topic":"Two","category":"lead_generation","caption_en":"Second","cta":"  ","pinned_comment_en":"","mood":"calm","hashtags_en":["x"]},
    {"date":"2027-01-10","channel":"Instagram","channel_key":"instagram","format":"Carousel","topic":"Three","category":"engagement"}
  ]'),
  ('mixed', '[{"date":"2027-01-03","channel":"Instagram","format":"Reel","topic":"One"}]'),
  ('blog', '[{"date":"2027-01-03","channel":"Blog","channel_key":"blog","format":"","topic":"Guide","title_ar":"دليل","title_en":"Guide","body_ar":"## مقال","body_en":"## Article"}]');
grant select on calendars to authenticated, anon, service_role;

-- The consolidator's answer is saved whole under "data", so the calendar is at data.data.calendar.
create function pg_temp.result_of(_name text) returns jsonb language sql as
  $$ select jsonb_build_object('narrative', 'n', 'data', jsonb_build_object('narrative', 'n', 'data', jsonb_build_object('calendar', entries))) from calendars where name = _name $$;

insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, options, created_by)
  select r.id, f.agency_a, f.client_a, 'content_calendar', 'en', 'completed'::run_status, r.verdict::qa_verdict, pg_temp.result_of(r.calendar), r.options::jsonb, f.owner_a
    from fx f, lateral (values
      (f.run_social, 'pass', 'social', '{"channel":"instagram","language":"en"}'),
      (f.run_checked, 'blocked', 'social', '{"channel":"instagram","language":"en"}'),
      (f.run_mixed, 'pass', 'mixed', '{"language":"en"}'),
      (f.run_blog, 'pass', 'blog', '{"channel":"blog","language":"both","length":"2w","per_week":1,"article_length":"short"}')
    ) r(id, verdict, calendar, options);

-- An older result, with the calendar one level up.
insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, options, created_by)
  select f.run_flat, f.agency_a, f.client_a, 'content_calendar', 'en', 'completed', 'pass',
         jsonb_build_object('narrative', 'n', 'data', jsonb_build_object('calendar', c.entries)), '{"channel":"instagram","language":"en"}', f.owner_a
    from fx f, calendars c where c.name = 'social';

-- What a finished calendar run holds, so every box can be run again.
update runs set plan = '{"steps":[{"agent":"content_social","depends_on":[]}]}' where id = (select run_social from fx);
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status)
  select f.run_social, f.agency_a, f.client_a, s.key, 'qa_reviewer', 'completed'
    from fx f, unnest(array['plan', 'spec:content_social', 'cal:1', 'consolidate', 'qa', 'consolidate_r1', 'qa_r1']) s(key);

-- The worker's part of a re-run: every box done and a new result saved.
create function pg_temp.finish(_run uuid) returns void language plpgsql security definer as $$
begin
  insert into public.run_steps(run_id, agency_id, client_id, step_key, agent_key, status)
    select _run, f.agency_a, f.client_a, s.key, 'qa_reviewer', 'completed'
      from fx f, unnest(array['plan', 'spec:content_social', 'cal:1', 'consolidate', 'qa', 'consolidate_r1', 'qa_r1']) s(key)
    on conflict (run_id, step_key) do update set status = 'completed';
  update public.runs set status = 'completed', qa_verdict = 'pass', result = pg_temp.result_of('social'),
    plan = '{"steps":[{"agent":"content_social","depends_on":[]}]}' where id = _run;
end $$;
grant execute on function pg_temp.finish(uuid), pg_temp.result_of(text) to authenticated;

-- Adding -----------------------------------------------------------------------
select is((select calendar_version from runs where id = (select run_social from fx)), 1, 'a calendar starts at version 1');
select tests.authenticate_as(owner_a) from fx;
select is(add_calendar_posts((select run_social from fx), 1, '{1,3}', false), 2, 'two posts are added');
select results_eq(
  $$ select source_position, scheduled_on, scheduled_time, channel, language, status, source_calendar_version, client_id
       from posts order by source_position $$,
  $$ select v.pos, v.day, null::time, 'instagram', 'en', 'draft', 1, (select client_a from fx)
       from (values (1, '2027-01-03'::date), (3, '2027-01-10'::date)) v(pos, day) $$,
  'as drafts with the calendar''s date, channel, language and source');
select is((select content from posts where source_position = 1),
  '{"topic":"One","format":"Reel","category":"engagement","caption_en":"Hello","caption_ar":"أهلا","cta":"Book"}'::jsonb,
  'and its text');
select is((select content from posts where source_position = 3), '{"topic":"Three","format":"Carousel","category":"engagement"}'::jsonb,
  'a date whose post was never written keeps its topic and format');
select is((select count(*)::int from posts where source_run_id = (select run_social from fx) and agency_id = (select agency_a from fx)
  and created_by = (select owner_a from fx)), 2, 'they belong to the run, the agency and their author');
select is(add_calendar_posts((select run_social from fx), 1, '{1,2,3}', false), 1, 'only the missing one is added');
select is((select content from posts where source_position = 2), '{"topic":"Two","format":"Post","category":"lead_generation","caption_en":"Second"}'::jsonb,
  'blank, unknown and non-text parts are left out');
select is(add_calendar_posts((select run_social from fx), 1, '{1,2,3}', false), 0, 'adding them again adds nothing');
select tests.clear_authentication();
select results_eq(
  $$ select target_id, (metadata ->> 'count')::int from audit_events
      where action = 'post.added_from_calendar' and agency_id = (select agency_a from fx) order by 2 desc $$,
  $$ select run_social::text, c from fx, (values (2), (1)) v(c) $$,
  'each addition is audited once, with its count');

-- Positions --------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select add_calendar_posts((select run_social from fx), 1, '{4}', false) $$, 'P0001', 'GP:invalid_input', 'a position past the calendar');
select throws_ok($$ select add_calendar_posts((select run_social from fx), 1, '{0}', false) $$, 'P0001', 'GP:invalid_input', 'positions start at 1');
select throws_ok($$ select add_calendar_posts((select run_social from fx), 1, '{}', false) $$, 'P0001', 'GP:invalid_input', 'nothing chosen');
select throws_ok($$ select add_calendar_posts((select run_social from fx), 1, array[1, null], false) $$, 'P0001', 'GP:invalid_input', 'an empty position');
select throws_ok($$ select add_calendar_posts((select run_mixed from fx), 1, '{1}', false) $$, 'P0001', 'GP:calendar_mixed', 'an older mixed calendar');

select is(add_calendar_posts((select run_flat from fx), 1, '{1}', false), 1, 'an older result with the calendar one level up');
select is((select content ->> 'topic' || '|' || scheduled_on from posts where source_run_id = (select run_flat from fx)), 'One|2027-01-03',
  'gives the same post');

-- Both languages in one post ----------------------------------------------------
select is(add_calendar_posts((select run_blog from fx), 1, '{1}', false), 1, 'a blog article is added');
select is(
  (select language || '|' || (content ->> 'body_ar') || '|' || (content ->> 'body_en') from posts where source_run_id = (select run_blog from fx)),
  'both|## مقال|## Article', 'with both languages in one post');

-- Who --------------------------------------------------------------------------
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select add_calendar_posts((select run_social from fx), 1, '{1}', false) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot add');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select add_calendar_posts((select run_social from fx), 1, '{1}', false) $$, 'P0001', 'GP:not_allowed', 'nor another agency');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select add_calendar_posts((select run_social from fx), 1, '{1}', false) $$, '42501', null, 'nor a visitor');
select tests.clear_authentication();

-- The quality check -------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select add_calendar_posts((select run_checked from fx), 1, '{1}', true) $$, 'P0001', 'GP:share_blocked', 'a blocked report gives no posts, override or not');
select tests.clear_authentication();
update runs set qa_verdict = 'needs_revision' where id = (select run_checked from fx);
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select add_calendar_posts((select run_checked from fx), 1, '{1}', false) $$, 'P0001', 'GP:share_needs_override', 'one that did not pass needs the override');
select is(add_calendar_posts((select run_checked from fx), 1, '{1}', true), 1, 'and works with it');
select tests.clear_authentication();
update runs set qa_verdict = 'not_checked' where id = (select run_checked from fx);
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select add_calendar_posts((select run_checked from fx), 1, '{2}', null) $$, 'P0001', 'GP:share_needs_override', 'so does one that was never checked');
select is(add_calendar_posts((select run_checked from fx), 1, '{2}', true), 1, 'and works with it');
select tests.clear_authentication();
select results_eq(
  $$ select target_id, metadata ->> 'qa_verdict' from audit_events
      where action = 'post.qa_override' and agency_id = (select agency_a from fx) order by 2 $$,
  $$ select run_checked::text, v from fx, (values ('needs_revision'), ('not_checked')) x(v) $$,
  'each override is audited');

-- Re-runs ------------------------------------------------------------------------
create temp table first_post as select id, content, source_calendar_version from posts
  where source_run_id = (select run_social from fx) and source_position = 1;
grant select on first_post to authenticated;
select tests.authenticate_as(owner_a) from fx;
select rerun_run_from((select run_social from fx), 'calendar');
select is((select calendar_version from runs where id = (select run_social from fx)), 2, 'writing the posts again is a new calendar');
select throws_ok($$ select add_calendar_posts((select run_social from fx), 2, '{1}', false) $$, 'P0001', 'GP:invalid_input', 'nothing is added while it is being written');
select pg_temp.finish((select run_social from fx));
-- A page opened before the re-run shows other posts at these positions.
select throws_ok($$ select add_calendar_posts((select run_social from fx), 1, '{1}', false) $$, 'P0001', 'GP:report_conflict', 'the old calendar''s page adds nothing');
select throws_ok($$ select add_calendar_posts((select run_social from fx), null, '{1}', false) $$, 'P0001', 'GP:report_conflict', 'nor does a request that names none');
select throws_ok($$ select add_calendar_posts((select run_social from fx), 3, '{1}', false) $$, 'P0001', 'GP:report_conflict', 'or a calendar the run does not hold');
select is(add_calendar_posts((select run_social from fx), 2, '{1}', false), 1, 'its first post is added again');
select is((select count(*)::int from posts where source_run_id = (select run_social from fx) and source_position = 1), 2, 'as a second post');
select results_eq(
  $$ select p.id, p.content, p.source_calendar_version from posts p join first_post f using (id) $$,
  $$ select id, content, source_calendar_version from first_post $$,
  'and the first is unchanged');

select rerun_run_from((select run_social from fx), 'qa');
select pg_temp.finish((select run_social from fx));
select is((select calendar_version from runs where id = (select run_social from fx)), 2, 'checking again keeps the calendar');
select is(add_calendar_posts((select run_social from fx), 2, '{1}', false), 0, 'so nothing is added twice');

select rerun_run_from((select run_social from fx), 'consolidate');
select pg_temp.finish((select run_social from fx));
select rerun_run_from((select run_social from fx), 'consolidate_r1');
select pg_temp.finish((select run_social from fx));
select rerun_run_from((select run_social from fx), 'qa_r1');
select pg_temp.finish((select run_social from fx));
select is((select calendar_version from runs where id = (select run_social from fx)), 2, 'so do the other checks and the summary');

select rerun_run_from((select run_social from fx), 'spec:content_social');
select pg_temp.finish((select run_social from fx));
select is((select calendar_version from runs where id = (select run_social from fx)), 3, 'planning the dates again is a new calendar');
select rerun_run_from((select run_social from fx), 'plan');
select pg_temp.finish((select run_social from fx));
select is((select calendar_version from runs where id = (select run_social from fx)), 4, 'and so is planning afresh');

select tests.clear_authentication();
update run_steps set status = 'failed' where run_id = (select run_social from fx) and step_key = 'qa';
alter table runs disable trigger runs_status_guard;
update runs set status = 'failed', result = null, qa_verdict = null where id = (select run_social from fx);
alter table runs enable trigger runs_status_guard;
select tests.authenticate_as(owner_a) from fx;
select retry_run((select run_social from fx));
select is((select calendar_version from runs where id = (select run_social from fx)), 4, 'retrying a failed run keeps the version');
select tests.clear_authentication();

select * from finish();
rollback;
