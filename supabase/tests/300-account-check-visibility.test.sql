begin;
select plan(18);

create temp table fx as select
  tests.create_user('av-owner@x.com') as owner_a,
  tests.create_user('av-strat@x.com') as strat_a,
  tests.create_user('av-viewer@x.com') as viewer_a,
  '00000000-0000-0000-0000-000000030001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000030ca01'::uuid as c1,
  '00000000-0000-0000-0000-00000030a001'::uuid as run_checked,
  '00000000-0000-0000-0000-00000030a002'::uuid as run_skipped,
  '00000000-0000-0000-0000-00000030a003'::uuid as run_plain;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx;
insert into clients(id, agency_id, name, created_by) select c1, agency_a, 'Sahel Dental', owner_a from fx;
insert into client_members(client_id, user_id, agency_id)
  select c1, strat_a, agency_a from fx union all
  select c1, viewer_a, agency_a from fx;
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, counts_toward_usage, cost_ceiling_usd)
  select r.id, agency_a, c1, 'custom', 'en', 'completed'::run_status, 'pass'::qa_verdict,
         '{"narrative":"Text","data":{"narrative":"Text","data":{"metrics":[]}}}'::jsonb, false, 2
    from fx, lateral (values (run_checked), (run_skipped), (run_plain)) r(id);
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, narrative, data)
  select run_checked, agency_a, c1, 'check:account', 'account_analyst', 'completed'::step_status, 'Summary',
         '{"status":"checked","reason":null,"platform":"instagram","handle":"sahel","readAt":"2026-12-15T10:00:00.000Z","summary":"Summary","findings":[{"text":"Reels lead","postIds":["1"]}],"postsPerWeek":1.4,"formats":[{"format":"reel","posts":3,"medianEngagement":120}],"missing":["Story views"],"dropped":2,"tools":[{"name":"get_profile","ok":true,"chars":90}]}'::jsonb from fx union all
  select run_skipped, agency_a, c1, 'check:account', 'account_analyst', 'completed'::step_status, null,
         '{"status":"skipped","reason":"no_account","platform":"instagram","handle":null,"summary":null,"findings":[]}'::jsonb from fx;

select is((select account_check_visible from runs where id = (select run_checked from fx)), false, 'the check is hidden from the client by default');

-- Who may change it -----------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select set_account_check_visibility((select run_checked from fx), true) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot show the check');
select tests.clear_authentication();
select is((select account_check_visible from runs where id = (select run_checked from fx)), false, 'the refused change left it hidden');

select tests.authenticate_anon();
select throws_ok($$ select set_account_check_visibility((select run_checked from fx), true) $$, '42501', null, 'a visitor cannot call it');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select set_account_check_visibility('00000000-0000-0000-0000-00000030ffff', true) $$, 'P0001', 'GP:not_found', 'an unknown run is not found');
select lives_ok($$ select set_account_check_visibility((select run_checked from fx), true) $$, 'the owner can show it');
select tests.clear_authentication();
select is((select account_check_visible from runs where id = (select run_checked from fx)), true, 'the run now shows it');
select is((select count(*)::int from audit_events where action = 'report.account_check_shown' and agency_id = (select agency_a from fx)
            and target_id = (select run_checked::text from fx) and metadata = '{"visible":true}'::jsonb), 1, 'showing it is audited with the flag');

-- The shared page ---------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
create temp table tok(k text primary key, t text);
grant all on tok to authenticated, anon;
insert into tok select 'checked', create_share_link((select run_checked from fx), 1, false, null, false);
insert into tok select 'skipped', create_share_link((select run_skipped from fx), 1, false, null, false);
insert into tok select 'plain', create_share_link((select run_plain from fx), 1, false, null, false);
select lives_ok($$ select set_account_check_visibility((select run_skipped from fx), true) $$, 'a strategist of the client can show a check');
-- Turning it off again is audited too.
select lives_ok($$ select set_account_check_visibility((select run_plain from fx), true) $$, 'also on a run that has no check');
select set_account_check_visibility((select run_plain from fx), false);
select tests.clear_authentication();

select tests.authenticate_anon();
select is((select get_shared_report((select t from tok where k = 'checked')) -> 'account_check' -> 'findings' -> 0 ->> 'text'), 'Reels lead', 'a visible, checked account check is on the shared page');
-- Rule 21: the shared page gets what the section shows and none of the step's internals.
select is((select array(select jsonb_object_keys(get_shared_report((select t from tok where k = 'checked')) -> 'account_check') order by 1)),
  array['findings','formats','handle','platform','postsPerWeek','readAt','status','summary'], 'the shared check has only the keys the section shows');
select ok(not (get_shared_report((select t from tok where k = 'checked')) -> 'account_check') ?| array['tools','dropped','missing','postIds','reason'], 'no tools, dropped, missing, postIds or reason on the shared check');
select is((select get_shared_report((select t from tok where k = 'checked')) -> 'account_check' -> 'findings' -> 0), '{"text":"Reels lead"}'::jsonb, 'a shared finding is its text only (no post ids)');
select is((select get_shared_report((select t from tok where k = 'checked')) -> 'account_check' -> 'formats' -> 0 ->> 'medianEngagement'), '120', 'the formats and the posting rate are shared as they are');
select is((select get_shared_report((select t from tok where k = 'skipped')) -> 'account_check'), 'null'::jsonb, 'a skipped check is never shared, even when visible');
select is((select get_shared_report((select t from tok where k = 'plain')) -> 'account_check'), 'null'::jsonb, 'a run without a check shares none');
select tests.clear_authentication();

select tests.authenticate_as(owner_a) from fx;
select set_account_check_visibility((select run_checked from fx), false);
select tests.clear_authentication();
select tests.authenticate_anon();
select is((select get_shared_report((select t from tok where k = 'checked')) -> 'account_check'), 'null'::jsonb, 'hiding it again removes it from the shared page');
select tests.clear_authentication();

select * from finish();
rollback;
