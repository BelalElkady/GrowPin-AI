begin;
select plan(16);

create temp table fx as select
  tests.create_user('rv-owner@x.com') as owner_a,
  tests.create_user('rv-strat@x.com') as strat_a,
  tests.create_user('rv-other@x.com') as strat_other,
  tests.create_user('rv-viewer@x.com') as viewer_a,
  tests.create_user('rv-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000f1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000f2001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000fca01'::uuid as client_a,
  '00000000-0000-0000-0000-0000000fcb01'::uuid as client_b,
  '00000000-0000-0000-0000-0000000fa001'::uuid as run_done,
  '00000000-0000-0000-0000-0000000fa002'::uuid as run_queued;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, strat_other, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a, agency_a, 'A', owner_a from fx union all
  select client_b, agency_b, 'B', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a, strat_a, agency_a from fx union all
  select client_a, viewer_a, agency_a from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, result, counts_toward_usage, cost_ceiling_usd)
  select run_done, agency_a, client_a, 'custom', 'en', 'completed'::run_status, '{"narrative":"n","data":{"narrative":"n","data":{}}}'::jsonb, false, 2 from fx union all
  select run_queued, agency_a, client_a, 'custom', 'en', 'queued'::run_status, null, false, 2 from fx;

-- An assigned strategist saves versions ------------------------------------
select tests.authenticate_as(strat_a) from fx;
select is(save_report_version((select run_done from fx), 1, 'Edited', '{"metrics":[]}'), 2, 'first save is version 2');
select is(save_report_version((select run_done from fx), 2, 'Edited again', '{"metrics":[]}'), 3, 'next save is version 3');
select throws_ok($$ select save_report_version((select run_done from fx), 2, 'Stale', '{}') $$, 'P0001', 'GP:report_conflict', 'saving from an old version is a conflict');
select throws_ok($$ select save_report_version((select run_done from fx), 3, '   ', '{}') $$, 'P0001', 'GP:invalid_input', 'empty narrative rejected');
select throws_ok($$ select save_report_version((select run_done from fx), 3, 'x', '[]') $$, 'P0001', 'GP:invalid_input', 'data must be an object');
select throws_ok($$ select save_report_version((select run_queued from fx), 1, 'x', '{}') $$, 'P0001', 'GP:invalid_input', 'a run without a result cannot be edited');
select is((select count(*)::int from report_versions), 2, 'the assigned strategist reads the versions');
select throws_ok($$ insert into report_versions(run_id, agency_id, client_id, version, narrative, data) select run_done, agency_a, client_a, 9, 'x', '{}' from fx $$, '42501', null, 'no direct insert');
select throws_ok($$ update report_versions set narrative = 'x' $$, '42501', null, 'no direct update');
select throws_ok($$ delete from report_versions $$, '42501', null, 'no direct delete');
select tests.clear_authentication();

select is((select count(*)::int from audit_events where action = 'report.edited' and agency_id = (select agency_a from fx)), 2, 'each save is audited');

-- Others -----------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select save_report_version((select run_done from fx), 3, 'x', '{}') $$, 'P0001', 'GP:not_allowed', 'a viewer cannot edit');
select is((select count(*)::int from report_versions), 2, 'a viewer can read versions of an assigned client');
select tests.clear_authentication();

select tests.authenticate_as(strat_other) from fx;
select throws_ok($$ select save_report_version((select run_done from fx), 3, 'x', '{}') $$, 'P0001', 'GP:not_allowed', 'an unassigned strategist cannot edit');
select is((select count(*)::int from report_versions), 0, 'an unassigned strategist sees no versions');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select is((select count(*)::int from report_versions), 0, 'another agency sees no versions');
select tests.clear_authentication();

select * from finish();
rollback;
