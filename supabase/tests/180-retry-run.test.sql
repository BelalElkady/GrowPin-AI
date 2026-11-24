begin;
select plan(15);

create temp table fx as select
  tests.create_user('rr-owner@x.com') as owner_a,
  tests.create_user('rr-strat@x.com') as strat_a,
  tests.create_user('rr-other@x.com') as strat_other,
  tests.create_user('rr-viewer@x.com') as viewer_a,
  '00000000-0000-0000-0000-0000000e3001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000eca21'::uuid as client_a,
  '00000000-0000-0000-0000-0000000ea101'::uuid as run_failed,
  '00000000-0000-0000-0000-0000000ea102'::uuid as run_done,
  '00000000-0000-0000-0000-0000000ea103'::uuid as run_refunded;
grant select on fx to authenticated, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, strat_other, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'A', owner_a from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a, strat_a, agency_a from fx union all
  select client_a, viewer_a, agency_a from fx;
-- The agency has a generous plan so usage limits do not interfere, except in the refund case below.
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 'test' from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, error_code, plan, cost_ceiling_usd, finished_at)
  select run_failed, agency_a, client_a, 'custom', 'en', 'failed'::run_status, 'truncated', '{"objective":"x","steps":[],"questions":[]}'::jsonb, 2, now() from fx union all
  select run_refunded, agency_a, client_a, 'custom', 'en', 'failed'::run_status, 'invalid_plan', null, 2, now() from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, cost_ceiling_usd)
  select run_done, agency_a, client_a, 'custom', 'en', 'queued'::run_status, 2 from fx;
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, attempt, narrative, data, cost_usd, error_code)
  select run_failed, agency_a, client_a, 'plan', 'director_plan', 'completed'::step_status, 1, null, '{"ok":1}'::jsonb, 0.01, null from fx union all
  select run_failed, agency_a, client_a, 'spec:strategy', 'strategy', 'completed'::step_status, 1, 'Strategy text', '{}'::jsonb, 0.02, null from fx union all
  select run_failed, agency_a, client_a, 'qa', 'qa_reviewer', 'incomplete'::step_status, 3, null, null, 0.005, 'truncated' from fx;

-- Who can retry -----------------------------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select retry_run((select run_failed from fx)) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot retry');
select tests.clear_authentication();
select tests.authenticate_as(strat_other) from fx;
select throws_ok($$ select retry_run((select run_failed from fx)) $$, 'P0001', 'GP:not_allowed', 'an unassigned strategist cannot retry');
select tests.clear_authentication();

select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select retry_run((select run_done from fx)) $$, 'P0001', 'GP:invalid_input', 'only a failed run can be retried');
select throws_ok($$ update runs set status = 'queued' where id = (select run_failed from fx) $$, '42501', null, 'a person cannot move a run directly');

-- The retry -----------------------------------------------------------------------------------------
select lives_ok($$ select retry_run((select run_failed from fx)) $$, 'an assigned strategist retries the failed run');
select tests.clear_authentication();
select results_eq($$ select status::text, error_code, finished_at is null from runs where id = (select run_failed from fx) $$,
  $$ values ('queued'::text, null::text, true) $$, 'the run is queued again, with no error');
select results_eq($$ select status::text, attempt from run_steps where run_id = (select run_failed from fx) and step_key = 'qa' $$,
  $$ values ('queued'::text, 0) $$, 'the step that failed gets a fresh set of attempts');
select results_eq($$ select step_key, status::text from run_steps where run_id = (select run_failed from fx) and step_key <> 'qa' order by step_key $$,
  $$ values ('plan'::text, 'completed'::text), ('spec:strategy', 'completed') $$, 'finished steps stay finished');
select is((select plan ->> 'objective' from runs where id = (select run_failed from fx)), 'x', 'the plan is kept, so the run resumes instead of starting over');
select is((select count(*)::int from audit_events where action = 'run.retried' and agency_id = (select agency_a from fx)), 1, 'the retry is audited');

-- The guard still protects finished runs --------------------------------------------------------------
update runs set status = 'failed' where id = (select run_failed from fx);
select throws_ok($$ update runs set status = 'queued' where id = (select run_failed from fx) $$, 'P0001', 'GP:invalid_input', 'without retry_run a failed run still cannot be reopened');
select throws_ok($$ update runs set status = 'running' where id = (select run_refunded from fx) $$, 'P0001', 'GP:invalid_input', 'nor moved to any other status');

-- A refunded run counts again, within the plan ---------------------------------------------------------
update runs set counts_toward_usage = false where id = (select run_refunded from fx);
update private.run_usage set counts = false where run_id = (select run_refunded from fx);
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select retry_run((select run_refunded from fx)) $$, 'a refunded run can be retried when the plan has room');
select tests.clear_authentication();
select is((select counts_toward_usage from runs where id = (select run_refunded from fx)), true, 'and it counts toward usage again');
update runs set status = 'failed', counts_toward_usage = false where id = (select run_refunded from fx);
update private.run_usage set counts = false where run_id = (select run_refunded from fx);
update agency_plan_grants set revoked_at = now() where agency_id = (select agency_a from fx);
insert into runs(agency_id, client_id, type_key, language, status, cost_ceiling_usd) select agency_a, client_a, 'custom', 'en', 'queued'::run_status, 2 from fx;
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select retry_run((select run_refunded from fx)) $$, 'P0001', 'GP:limit_runs', 'a refunded run is not reopened when the plan has no room');
select tests.clear_authentication();

select * from finish();
rollback;
