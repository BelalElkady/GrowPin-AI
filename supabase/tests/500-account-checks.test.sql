begin;
select plan(19);

create temp table fx as select
  tests.create_user('ac-owner@x.com') as owner_a,
  '00000000-0000-0000-0000-000000050001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000050ca01'::uuid as c1,
  '00000000-0000-0000-0000-00000050a001'::uuid as run_plan,
  '00000000-0000-0000-0000-00000050a002'::uuid as run_calendar,
  '00000000-0000-0000-0000-00000050a003'::uuid as run_brief,
  '00000000-0000-0000-0000-00000050a004'::uuid as run_again;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 'test' from fx;
insert into clients(id, agency_id, name, created_by) select c1, agency_a, 'Sahel Dental', owner_a from fx;
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, flow, plan, qa_verdict, result, counts_toward_usage, cost_ceiling_usd, finished_at)
  select r.id, agency_a, c1, 'custom', 'en', 'completed'::run_status, r.flow, r.plan, 'pass'::qa_verdict,
         '{"narrative":"Text","data":{"narrative":"Text","data":{"metrics":[]}}}'::jsonb, false, 2, now()
    from fx, lateral (values
      (run_plan, 2, '{"managers":["marketing","sales"],"steps":[]}'::jsonb), (run_calendar, 1, null),
      (run_brief, 2, '{"managers":["marketing","sales"],"steps":[]}'::jsonb), (run_again, 2, '{"managers":["marketing","sales"],"steps":[]}'::jsonb)) r(id, flow, plan);

create function pg_temp.checked(_platform text, _figures text) returns jsonb language sql as $$
  select jsonb_build_object('status', 'checked', 'reason', null, 'platform', _platform, 'handle', 'sahel', 'readAt', '2026-12-24T10:00:00.000Z',
    'summary', 'Summary', 'findings', '[{"text":"Reels lead","postIds":["1"]}]'::jsonb, 'postsPerWeek', 1.4,
    'formats', '[{"format":"reel","posts":3,"medianEngagement":120}]'::jsonb, 'missing', '["Story views"]'::jsonb, 'dropped', 2,
    'tools', '[{"name":"get_profile","ok":true,"chars":90}]'::jsonb) || coalesce(jsonb_build_object('figures', _figures::jsonb), '{}') $$;
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, data)
  -- Facebook first, so the order below is the function's and not the table's.
  select run_plan, agency_a, c1, 'check:facebook', 'account_analyst', 'completed'::step_status, pg_temp.checked('facebook', '[{"key":"views","value":null,"period":"days_28"}]') from fx union all
  select run_plan, agency_a, c1, 'check:instagram', 'account_analyst', 'completed', pg_temp.checked('instagram', '[{"key":"followers","value":4200,"period":"now","secret":"x"}]') from fx union all
  select run_calendar, agency_a, c1, 'check:account', 'account_analyst', 'completed', pg_temp.checked('instagram', '"none"') from fx;
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, narrative, data)
  select r, agency_a, c1, k, 'director_plan', 'completed'::step_status, 'T', '{}'
    from fx, unnest(array[run_brief, run_again]) r, unnest(array['plan', 'check:instagram', 'brief:marketing', 'brief:sales', 'consolidate', 'qa']) k;
update run_steps set data = pg_temp.checked('instagram', '[]') where run_id = (select run_brief from fx) and step_key = 'check:instagram';
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, data)
  select run_brief, agency_a, c1, 'check:facebook', 'account_analyst', 'completed', '{"status":"skipped","reason":"expired","platform":"facebook"}' from fx;

create temp table tok(k text primary key, t text);
grant all on tok to authenticated, anon;
create function pg_temp.shared(_k text) returns jsonb language sql as $$ select public.get_shared_report((select t from tok where k = _k)) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

select tests.authenticate_as(owner_a) from fx;
insert into tok select 'plan', create_share_link((select run_plan from fx), 1, false, null, false);
insert into tok select 'calendar', create_share_link((select run_calendar from fx), 1, false, null, false);
select tests.clear_authentication();

-- The shared page -------------------------------------------------------------------------------------
select tests.authenticate_anon();
select is(pg_temp.shared('plan') -> 'account_checks', '[]'::jsonb, 'the checks are hidden until the agency shows them');
select tests.clear_authentication();
select tests.authenticate_as(owner_a) from fx;
select set_account_check_visibility((select run_plan from fx), true);
select set_account_check_visibility((select run_calendar from fx), true);
select tests.clear_authentication();

select tests.authenticate_anon();
select is((select array_agg(c.v ->> 'platform' order by c.n) from jsonb_array_elements(pg_temp.shared('plan') -> 'account_checks') with ordinality c(v, n)),
  array['instagram', 'facebook'], 'one switch shows every check, Instagram first');
select is(pg_temp.shared('plan') -> 'account_checks' -> 0 -> 'figures', '[{"key":"followers","value":4200,"period":"now"}]'::jsonb, 'a figure is shared as its key, value and period only');
select is(pg_temp.shared('plan') -> 'account_checks' -> 1 -> 'figures' -> 0 -> 'value', 'null'::jsonb, 'a figure the platform did not give stays null, not 0');
select is((select array(select jsonb_object_keys(pg_temp.shared('plan') -> 'account_checks' -> 0) order by 1)),
  array['figures','findings','formats','handle','platform','postsPerWeek','readAt','status','summary'], 'a shared check has only the keys the section shows');
select is(pg_temp.shared('plan') -> 'account_checks' -> 0 -> 'findings' -> 0, '{"text":"Reels lead"}'::jsonb, 'a shared finding is its text only');
select is(pg_temp.shared('plan') -> 'account_check', 'null'::jsonb, 'a plan has no calendar check');
select is(pg_temp.shared('calendar') -> 'account_check' ->> 'platform', 'instagram', 'a calendar''s check is still where the website from before looks');
select is(jsonb_array_length(pg_temp.shared('calendar') -> 'account_checks'), 1, 'and in the list too');
select is(pg_temp.shared('calendar') -> 'account_checks' -> 0 -> 'figures', '[]'::jsonb, 'figures that are not a list are none');
select tests.clear_authentication();

update run_steps set data = '{"status":"skipped","reason":"expired","platform":"facebook"}' where step_key = 'check:facebook';
select tests.authenticate_anon();
select is(jsonb_array_length(pg_temp.shared('plan') -> 'account_checks'), 1, 'a skipped check beside a finished one is left out');
select throws_ok($$ select private.shared_account_check('{}') $$, '42501', null, 'a visitor cannot call the helper');
select tests.clear_authentication();

-- Re-runs -----------------------------------------------------------------------------------------------
create function pg_temp.kept(_run uuid) returns text language sql as $$
  select string_agg(s.step_key, ' ' order by s.step_key) from public.run_steps s where s.run_id = _run and s.status = 'completed' $$;
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select rerun_run_from((select run_brief from fx), 'check:instagram') $$, 'P0001', 'GP:invalid_input', 'a check is not a place to start from');
select lives_ok($$ select rerun_run_from((select run_brief from fx), 'brief:sales') $$, 'from a manager''s brief');
select lives_ok($$ select rerun_run_from((select run_again from fx), 'plan') $$, 'from the direction');
select tests.clear_authentication();
select is(pg_temp.kept((select run_brief from fx)), 'brief:marketing check:instagram plan', 'a new brief keeps what the accounts showed, like the other brief, and tries a skipped one again');
select is((select status::text from run_steps where run_id = (select run_brief from fx) and step_key = 'brief:sales'), 'queued', 'that brief runs again');
select is((select count(*)::int from run_steps where run_id = (select run_again from fx) and step_key like 'check:%'), 0, 'a new direction checks the accounts again');
select is((select plan from runs where id = (select run_brief from fx)), null, 'and both make a new plan');

select * from finish();
rollback;
