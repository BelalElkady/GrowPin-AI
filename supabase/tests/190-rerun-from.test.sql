begin;
select plan(30);

create temp table fx as select
  tests.create_user('rf-owner@x.com') as owner_a,
  tests.create_user('rf-strat@x.com') as strat_a,
  tests.create_user('rf-other@x.com') as strat_other,
  tests.create_user('rf-viewer@x.com') as viewer_a,
  '00000000-0000-0000-0000-0000000e4001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000eca31'::uuid as client_a,
  '00000000-0000-0000-0000-0000000eb001'::uuid as run_a,
  '00000000-0000-0000-0000-0000000eb002'::uuid as run_b,
  '00000000-0000-0000-0000-0000000eb003'::uuid as run_c,
  '00000000-0000-0000-0000-0000000eb004'::uuid as run_d,
  '00000000-0000-0000-0000-0000000eb005'::uuid as run_active;
grant select on fx to authenticated, service_role;
insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, strat_other, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'A', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select client_a, strat_a, agency_a from fx union all select client_a, viewer_a, agency_a from fx;
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_a, 'pilot', 'test' from fx;

-- A finished run: plan, two chained specialists, one independent one, consolidation, QA, and a revision.
create function pg_temp.mk_run(_id uuid, _status public.run_status, _counts boolean default true) returns void language plpgsql as $$
declare _a uuid := '00000000-0000-0000-0000-0000000e4001'; _c uuid := '00000000-0000-0000-0000-0000000eca31';
begin
  insert into public.runs(id, agency_id, client_id, type_key, language, status, plan, questions, answers, context_snapshot, result, qa_verdict,
                          revision_count, cost_ceiling_usd, finished_at, counts_toward_usage)
  values (_id, _a, _c, 'custom', 'en', _status, '{"objective":"x","steps":[],"questions":["Q?"]}'::jsonb, '["Q?"]'::jsonb, '["A"]'::jsonb,
          '{"version":1}'::jsonb, '{"narrative":"n","data":{}}'::jsonb, case when _status = 'completed' then 'pass'::public.qa_verdict else null end,
          1, 2, now(), _counts);
  insert into public.run_steps(run_id, agency_id, client_id, step_key, agent_key, depends_on, status, attempt, narrative, data, cost_usd)
  values (_id, _a, _c, 'plan', 'director_plan', '{}', 'completed', 1, 'p', '{}', 0.01),
         (_id, _a, _c, 'spec:strategy', 'strategy', '{}', 'completed', 1, 's', '{}', 0.02),
         (_id, _a, _c, 'spec:paid_media', 'paid_media', '{strategy}', 'completed', 1, 'pm', '{}', 0.02),
         (_id, _a, _c, 'spec:seo', 'seo', '{}', 'completed', 1, 'seo', '{}', 0.02),
         (_id, _a, _c, 'consolidate', 'director_consolidate', '{}', 'completed', 1, 'c', '{}', 0.03),
         (_id, _a, _c, 'qa', 'qa_reviewer', '{}', 'completed', 1, 'q', '{}', 0.01),
         (_id, _a, _c, 'consolidate_r1', 'director_consolidate', '{}', 'completed', 1, 'c1', '{}', 0.03),
         (_id, _a, _c, 'qa_r1', 'qa_reviewer', '{}', 'completed', 1, 'q1', '{}', 0.01);
end $$;
select pg_temp.mk_run((select run_a from fx), 'completed');
select pg_temp.mk_run((select run_b from fx), 'failed');
select pg_temp.mk_run((select run_c from fx), 'completed');
select pg_temp.mk_run((select run_d from fx), 'cancelled', false);
insert into runs(id, agency_id, client_id, type_key, language, status, cost_ceiling_usd) select run_active, agency_a, client_a, 'custom', 'en', 'running'::run_status, 2 from fx;
update private.run_usage set counts = false where run_id = (select run_d from fx);

-- Who and when ---------------------------------------------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select rerun_run_from((select run_a from fx), 'qa') $$, 'P0001', 'GP:not_allowed', 'a viewer cannot re-run');
select tests.clear_authentication();
select tests.authenticate_as(strat_other) from fx;
select throws_ok($$ select rerun_run_from((select run_a from fx), 'qa') $$, 'P0001', 'GP:not_allowed', 'nor an unassigned strategist');
select tests.clear_authentication();
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select rerun_run_from((select run_active from fx), 'plan') $$, 'P0001', 'GP:invalid_input', 'a run that is still going cannot be re-run');
select throws_ok($$ select rerun_run_from((select run_a from fx), 'spec:ghost') $$, 'P0001', 'GP:invalid_input', 'a step that does not exist');
select throws_ok($$ select rerun_run_from((select run_a from fx), 'x; drop table runs') $$, 'P0001', 'GP:invalid_input', 'a malformed step key');

-- From a specialist: it, what depends on it, consolidation and QA run again ---------------------------------
select lives_ok($$ select rerun_run_from((select run_a from fx), 'spec:strategy') $$, 'an assigned strategist re-runs from a specialist');
select tests.clear_authentication();
select results_eq($$ select step_key, status::text, attempt from run_steps where run_id = (select run_a from fx) order by step_key $$,
  $$ values ('consolidate'::text, 'queued'::text, 0), ('plan', 'completed', 1), ('qa', 'queued', 0), ('spec:paid_media', 'queued', 0), ('spec:seo', 'completed', 1), ('spec:strategy', 'queued', 0) $$,
  'that specialist, its dependants, consolidation and QA are queued; the independent specialist and the plan keep their results');
select is((select narrative from run_steps where run_id = (select run_a from fx) and step_key = 'spec:strategy'), null, 'the redone step starts empty');
select results_eq($$ select status::text, qa_verdict::text, result is null, revision_count from runs where id = (select run_a from fx) $$,
  $$ values ('queued'::text, null::text, true, 0) $$, 'the run is queued with no result, verdict or revision');
select is((select count(*)::int from run_steps where run_id = (select run_a from fx) and step_key in ('consolidate_r1', 'qa_r1')), 0, 'the old revision steps are gone');
select ok((select cost_ceiling_usd from runs where id = (select run_a from fx)) > 2.1, 'the budget grows by a fresh allowance on top of what was spent');
select is((select count(*)::int from audit_events where action = 'run.rerun' and agency_id = (select agency_a from fx)), 1, 'the re-run is audited');

-- From the plan: everything starts again with fresh client data -------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select rerun_run_from((select run_b from fx), 'plan') $$, 'a failed run re-runs from the plan');
select tests.clear_authentication();
select results_eq($$ select step_key, status::text from run_steps where run_id = (select run_b from fx) $$, $$ values ('plan'::text, 'queued'::text) $$, 'only the plan step remains, queued');
select results_eq($$ select plan is null, questions is null, answers is null, context_snapshot is null from runs where id = (select run_b from fx) $$,
  $$ values (true, true, true, true) $$, 'the plan, its questions and answers and the context snapshot are cleared');

-- From QA: only QA ------------------------------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select rerun_run_from((select run_c from fx), 'qa') $$, 'a completed run re-runs from QA');
select tests.clear_authentication();
select results_eq($$ select step_key from run_steps where run_id = (select run_c from fx) and status = 'queued' order by step_key $$, $$ values ('qa'::text) $$, 'only QA is queued');
select is((select count(*)::int from run_steps where run_id = (select run_c from fx) and status = 'completed'), 5, 'the other finished steps are kept (plan, three specialists, consolidation)');

-- A cancelled run that was refunded counts again -----------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select lives_ok($$ select rerun_run_from((select run_d from fx), 'plan') $$, 'a cancelled run can be re-run');
select tests.clear_authentication();
select is((select counts_toward_usage from runs where id = (select run_d from fx)), true, 'and it counts toward usage again');

-- A cancelled run that never started any step -------------------------------------------------------------------
insert into runs(id, agency_id, client_id, type_key, language, status, plan, cost_ceiling_usd, finished_at)
  select '00000000-0000-0000-0000-0000000eb007', agency_a, client_a, 'custom', 'en', 'cancelled'::run_status,
         '{"objective":"x","steps":[{"agent":"seo","task":"t","depends_on":[]}],"questions":[]}'::jsonb, 2, now() from fx;
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select rerun_run_from('00000000-0000-0000-0000-0000000eb007', 'spec:ghost') $$, 'P0001', 'GP:invalid_input', 'a specialist that is not in the plan cannot be chosen');
select throws_ok($$ select rerun_run_from('00000000-0000-0000-0000-0000000eb007', 'spec:seo') $$, 'P0001', 'GP:previous_step_incomplete', 'a specialist cannot be chosen while the plan has not completed');
select lives_ok($$ select rerun_run_from('00000000-0000-0000-0000-0000000eb007', 'plan') $$, 'the plan can always be chosen');
select tests.clear_authentication();
select is((select status::text from runs where id = '00000000-0000-0000-0000-0000000eb007'), 'queued', 'and the run is queued again');

-- Earlier steps must be completed ---------------------------------------------------------------------------------
select pg_temp.mk_run('00000000-0000-0000-0000-0000000eb008', 'failed');
update run_steps set status = 'failed', error_code = 'upstream' where run_id = '00000000-0000-0000-0000-0000000eb008' and step_key = 'spec:strategy';
update runs set plan = '{"objective":"x","questions":[],"steps":[{"agent":"strategy","task":"t","depends_on":[]},{"agent":"paid_media","task":"t","depends_on":["strategy"]},{"agent":"seo","task":"t","depends_on":[]}]}'::jsonb
 where id = '00000000-0000-0000-0000-0000000eb008';
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select rerun_run_from('00000000-0000-0000-0000-0000000eb008', 'spec:paid_media') $$, 'P0001', 'GP:previous_step_incomplete', 'a specialist cannot be re-run while the one it waits for has not completed');
select throws_ok($$ select rerun_run_from('00000000-0000-0000-0000-0000000eb008', 'consolidate') $$, 'P0001', 'GP:previous_step_incomplete', 'consolidation needs every specialist completed');
select throws_ok($$ select rerun_run_from('00000000-0000-0000-0000-0000000eb008', 'qa') $$, 'P0001', 'GP:previous_step_incomplete', 'and so does QA');
select lives_ok($$ select rerun_run_from('00000000-0000-0000-0000-0000000eb008', 'spec:seo') $$, 'an independent specialist only needs the plan');
select tests.clear_authentication();

-- The guard ---------------------------------------------------------------------------------------------------
select pg_temp.mk_run('00000000-0000-0000-0000-0000000eb006', 'failed');
select throws_ok($$ update runs set status = 'queued' where id = '00000000-0000-0000-0000-0000000eb006' $$, 'P0001', 'GP:invalid_input', 'without the function a finished run still cannot be reopened');
select is(coalesce(current_setting('growpin.retrying', true), 'off'), 'off', 'the marker is switched off again after a re-run');

select * from finish();
rollback;
