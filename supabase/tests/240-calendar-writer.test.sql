begin;
select plan(15);

-- The agent and its prompts ---------------------------------------------------
select is((select kind::text from agents where key = 'calendar_writer'), 'calendar', 'the calendar writer exists');
select is((select model from agents where key = 'calendar_writer'), (select model from agents where key = 'content_social'),
  'it starts on the content specialist''s model');
select ok((select pv.body like '%On-screen text%' from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
  where a.key = 'calendar_writer'), 'it has an active prompt');
select ok((select pv.body like '%--- CONTENT CALENDAR v1 ---%' from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
  where a.key = 'content_social'), 'the content specialist plans the dates');
select ok((select pv.body like '%--- CONTENT CALENDAR v1 ---%' from agents a join prompt_versions pv on pv.agent_key = a.key and pv.version = a.active_version
  where a.key = 'director_consolidate'), 'the consolidation leaves the posts alone');
select ok((select count(*) >= 1 from prompt_versions where agent_key = 'content_social' and body not like '%--- CONTENT CALENDAR v1 ---%'),
  'the earlier prompt stays one click away');

create temp table fx as select
  tests.create_user('cal-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-0000000f1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000fca01'::uuid as client_a,
  '00000000-0000-0000-0000-0000000fa001'::uuid as run_cal,
  '00000000-0000-0000-0000-0000000fa002'::uuid as run_other;
grant select on fx to authenticated, anon, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'Sahel', owner_a from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, plan, counts_toward_usage, cost_ceiling_usd)
  select run_cal, agency_a, client_a, 'content_calendar', 'en', 'running'::run_status,
    '{"steps":[{"agent":"content_social","depends_on":[]}]}'::jsonb, true, 2 from fx union all
  select run_other, agency_a, client_a, 'custom', 'en', 'running'::run_status, null, true, 2 from fx;

-- A calendar run has room to write its posts -----------------------------------
select is((select cost_ceiling_usd from runs where id = (select run_cal from fx)), 4.0000, 'a calendar run may spend more');
select is((select cost_ceiling_usd from runs where id = (select run_other from fx)), 2.0000, 'other runs keep the usual ceiling');

insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, depends_on)
  select run_cal, agency_a, client_a, k, a, 'completed'::step_status, '{}'::text[]
    from fx, (values ('plan', 'director_plan'), ('spec:content_social', 'content_social'), ('cal:1', 'calendar_writer'),
      ('cal:2', 'calendar_writer'), ('consolidate', 'director_consolidate'), ('qa', 'qa_reviewer')) v(k, a);
update runs set status = 'failed', error_code = 'upstream' where id = (select run_cal from fx);

-- Running again from a chosen box ----------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select run_cal from fx), 'calendar') $$, 'the posts can be written again');
select tests.clear_authentication();
select is((select string_agg(step_key || ':' || status, ',' order by step_key) from run_steps where run_id = (select run_cal from fx)),
  'cal:1:queued,cal:2:queued,consolidate:completed,plan:completed,qa:queued,spec:content_social:completed',
  'the posts and the review run again; the plan, the dates and the consolidation are kept');
select is((select cost_ceiling_usd from runs where id = (select run_cal from fx)), 4.0000, 'with a calendar''s budget on top of what was spent');

update run_steps set status = 'completed' where run_id = (select run_cal from fx);
update runs set status = 'failed', error_code = 'upstream' where id = (select run_cal from fx);
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select rerun_run_from((select run_cal from fx), 'spec:content_social') $$, 'the dates can be planned again');
select tests.clear_authentication();
select is((select count(*)::int from run_steps where run_id = (select run_cal from fx) and step_key like 'cal:%'), 0,
  'new dates mean new posts');

update run_steps set status = 'completed' where run_id = (select run_cal from fx);
update runs set status = 'failed', error_code = 'upstream' where id = (select run_cal from fx);
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select rerun_run_from((select run_cal from fx), 'calendar') $$, 'P0001', 'GP:invalid_input', 'a run with no posts has no calendar box');
select throws_ok($$ select rerun_run_from((select run_cal from fx), 'cal:1') $$, 'P0001', 'GP:invalid_input', 'batches are not chosen one by one');
select tests.clear_authentication();

select * from finish();
rollback;
