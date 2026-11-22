begin;
select plan(114);

-- Fixture (as postgres) ---------------------------------------------------
create temp table fx as select
  tests.create_user('ownerA@x.com') as owner_a,
  tests.create_user('strat1@x.com') as strat_a1,
  tests.create_user('strat2@x.com') as strat_a2,
  tests.create_user('viewerA@x.com') as viewer_a,
  tests.create_user('ownerB@x.com') as owner_b,
  tests.create_user('padmin@x.com') as padmin,
  '00000000-0000-0000-0000-00000000a001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000000b001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000ca001'::uuid as client_a1,
  '00000000-0000-0000-0000-0000000cb001'::uuid as client_b1,
  '00000000-0000-0000-0000-0000000dd001'::uuid as doc_parsed,
  '00000000-0000-0000-0000-0000000dd002'::uuid as doc_pending,
  '00000000-0000-0000-0000-0000000dd003'::uuid as file_parsed;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a1, 'strategist' from fx union all
  select agency_a, strat_a2, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a1, agency_a, 'A1', owner_a from fx union all
  select client_b1, agency_b, 'B1', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a1, strat_a1, agency_a from fx union all
  select client_a1, viewer_a, agency_a from fx;
insert into platform_admins(user_id) select padmin from fx;
insert into client_documents(id, agency_id, client_id, file_name, storage_path, parse_status, text_content, uploaded_by)
  select doc_parsed, agency_a, client_a1, 'a.txt', 'x/run-test-a', 'parsed', 'hello', owner_a from fx union all
  select doc_pending, agency_a, client_a1, 'b.txt', 'x/run-test-b', 'pending', null, owner_a from fx;
insert into client_data_files(id, agency_id, client_id, file_name, storage_path, parse_status, kind, summary)
  select file_parsed, agency_a, client_a1, 'c.csv', 'x/run-test-c', 'parsed', 'crm', '{"rows":3}' from fx;

-- Deliverable types -------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select results_eq($$ select key from deliverable_types order by sort_order $$,
  $$ values ('lead_gen_90'::text), ('go_to_market'), ('paid_ads'), ('content_calendar'), ('custom') $$, 'five seeded deliverable types');
select results_eq($$ select core_agents from deliverable_types where key = 'lead_gen_90' $$,
  $$ values ('{strategy,paid_media,crm_automation,commercial}'::text[]) $$, 'lead_gen_90 core agents');
select throws_ok($$ update deliverable_types set active = false $$, '42501', null, 'no direct update of deliverable types');

-- Starting runs -----------------------------------------------------------
select lives_ok($$ select start_run((select client_a1 from fx), 'lead_gen_90', 'en', 'Brief', '{}') $$, 'assigned strategist starts a run');
select results_eq($$ select status::text, cost_ceiling_usd, language, type_key from runs $$,
  $$ values ('queued'::text, 2::numeric, 'en'::text, 'lead_gen_90'::text) $$, 'run is queued with the default ceiling');
select throws_ok($$ select start_run((select client_a1 from fx), 'nope', 'en', 'B', '{}') $$, 'P0001', 'GP:invalid_input', 'unknown type rejected');
select throws_ok($$ select start_run((select client_a1 from fx), 'lead_gen_90', 'fr', 'B', '{}') $$, 'P0001', 'GP:invalid_input', 'unknown language rejected');
select throws_ok($$ select start_run((select client_a1 from fx), 'lead_gen_90', 'en', 'B', '{qa_reviewer}') $$, 'P0001', 'GP:invalid_input', 'requested agent must be a specialist');
select throws_ok($$ select start_run((select client_a1 from fx), 'lead_gen_90', 'en', repeat('x', 8001), '{}') $$, 'P0001', 'GP:invalid_input', 'brief over 8000 characters rejected');
select lives_ok($$ select start_run((select client_a1 from fx), 'paid_ads', 'ar', repeat('x', 8000), '{seo}') $$, 'a requested specialist and an 8000-character brief are fine');
select throws_ok($$ insert into runs(agency_id, client_id, type_key, language, cost_ceiling_usd) select agency_a, client_a1, 'custom', 'en', 1 from fx $$, '42501', null, 'no direct insert into runs');
select throws_ok($$ update runs set status = 'completed' $$, '42501', null, 'no direct update of runs');
select throws_ok($$ select * from worker_claim_step((select id from runs limit 1), 'plan', 'director_plan', '{}', null) $$, '42501', null, 'authenticated cannot run worker RPCs');
select throws_ok($$ select * from private.run_waits $$, '42501', null, 'authenticated cannot read run waits');
select tests.clear_authentication();

create temp table rx as
  select (select id from runs where client_id = '00000000-0000-0000-0000-0000000ca001' and type_key = 'lead_gen_90') as run1,
         (select id from runs where client_id = '00000000-0000-0000-0000-0000000ca001' and type_key = 'paid_ads') as run2;
grant select on rx to authenticated, service_role;

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select start_run((select client_a1 from fx), 'lead_gen_90', 'en', 'B', '{}') $$, 'P0001', 'GP:not_allowed', 'viewer cannot start a run');
select results_eq($$ select count(*)::int from runs $$, $$ values (2) $$, 'viewer reads the client''s runs');
select throws_ok($$ select cancel_run((select run1 from rx)) $$, 'P0001', 'GP:not_allowed', 'viewer cannot cancel');
select tests.clear_authentication();

select tests.authenticate_as(strat_a2) from fx;
select throws_ok($$ select start_run((select client_a1 from fx), 'lead_gen_90', 'en', 'B', '{}') $$, 'P0001', 'GP:not_allowed', 'unassigned strategist cannot start a run');
select is_empty($$ select 1 from runs $$, 'unassigned strategist sees no runs');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select start_run((select client_a1 from fx), 'lead_gen_90', 'en', 'B', '{}') $$, 'P0001', 'GP:not_allowed', 'other agency cannot start a run');
select is_empty($$ select 1 from runs $$, 'other agency sees no runs');
select throws_ok($$ select cancel_run((select run1 from rx)) $$, 'P0001', 'GP:not_allowed', 'other agency cannot cancel');
select tests.clear_authentication();

select tests.authenticate_anon();
select throws_ok($$ select start_run('00000000-0000-0000-0000-0000000ca001', 'lead_gen_90', 'en', 'B', '{}') $$, '42501', null, 'anon cannot start a run');
select tests.clear_authentication();

select isnt_empty($$ select 1 from audit_events where action = 'run.started' $$, 'run.started is audited');

-- Worker: claiming and finishing steps -------------------------------------
select tests.authenticate_service();
select isnt_empty($$ select 1 from runs $$, 'service reads runs');
select throws_ok($$ insert into run_steps(run_id, agency_id, client_id, step_key) select run1, agency_a, client_a1, 'x' from rx, fx $$, '42501', null, 'service cannot insert steps directly');
select throws_ok($$ update runs set status = 'failed' $$, '42501', null, 'service cannot update runs directly');
select results_eq($$ select status::text, attempt, claimed from worker_claim_step((select run1 from rx), 'plan', 'director_plan', '{}', null) $$,
  $$ values ('running'::text, 1, true) $$, 'first claim runs attempt 1');
select results_eq($$ select status::text, attempt, claimed from worker_claim_step((select run1 from rx), 'plan', 'director_plan', '{}', null) $$,
  $$ values ('running'::text, 1, false) $$, 'a running step is not claimed again');
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'plan'), 'incomplete', null, null, 'invalid_output',
  'director_plan', 1, 'm/x', 10, 5, 0.01, 100, 'invalid_output') $$, 'finish attempt 1 as incomplete');
select results_eq($$ select status::text, attempt from worker_claim_step((select run1 from rx), 'plan', 'director_plan', '{}', null) $$,
  $$ values ('running'::text, 2) $$, 'an incomplete step is claimed again as attempt 2');
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'plan'), 'failed', null, null, 'upstream',
  'director_plan', 1, 'm/x', 10, 5, 0.01, 100, 'upstream') $$, 'finish attempt 2 as failed with a retryable error');
select results_eq($$ select status::text, attempt from worker_claim_step((select run1 from rx), 'plan', 'director_plan', '{}', null) $$,
  $$ values ('running'::text, 3) $$, 'a retryable failure is claimed again as attempt 3');
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'plan'), 'incomplete', null, null, 'truncated',
  'director_plan', 1, 'm/x', 10, 5, 0.01, 100, 'truncated') $$, 'finish attempt 3 as incomplete');
select results_eq($$ select status::text, attempt from worker_claim_step((select run1 from rx), 'plan', 'director_plan', '{}', null) $$,
  $$ values ('incomplete'::text, 3) $$, 'after three attempts the claim returns the step unchanged');
select results_eq($$ select data from run_steps where run_id = (select run1 from rx) and step_key = 'plan' $$, $$ values (null::jsonb) $$, 'no data stored for failed attempts without data');
select tests.clear_authentication();
-- A worker that died mid-attempt: the stale running step is taken over, or timed out at attempt 3.
select tests.authenticate_service();
select results_eq($$ select status::text, attempt, claimed from worker_claim_step((select run1 from rx), 'spec:analytics', 'analytics', '{}', null) $$,
  $$ values ('running'::text, 1, true) $$, 'claim spec:analytics');
select tests.clear_authentication();
update run_steps set started_at = now() - interval '11 minutes' where run_id = (select run1 from rx) and step_key = 'spec:analytics';
select tests.authenticate_service();
select results_eq($$ select status::text, attempt, claimed from worker_claim_step((select run1 from rx), 'spec:analytics', 'analytics', '{}', null) $$,
  $$ values ('running'::text, 2, true) $$, 'a stale running step is taken over as the next attempt');
select tests.clear_authentication();
update run_steps set started_at = now() - interval '11 minutes', attempt = 3 where run_id = (select run1 from rx) and step_key = 'spec:analytics';
select tests.authenticate_service();
select results_eq($$ select status::text, attempt, claimed from worker_claim_step((select run1 from rx), 'spec:analytics', 'analytics', '{}', null) $$,
  $$ values ('failed'::text, 3, false) $$, 'a stale third attempt fails with timeout');
select results_eq($$ select error_code from run_steps where run_id = (select run1 from rx) and step_key = 'spec:analytics' $$, $$ values ('timeout'::text) $$, 'timeout recorded');
select results_eq($$ select tokens_in, tokens_out, cost_usd from run_steps where run_id = (select run1 from rx) and step_key = 'plan' $$,
  $$ values (30, 15, 0.03::numeric) $$, 'step adds tokens and cost across attempts');
select results_eq($$ select count(*)::int, count(*) filter (where purpose = 'run_step' and step_id is not null and agency_id is not null)::int
  from ai_calls where run_id = (select run1 from rx) $$, $$ values (3, 3) $$, 'one ai_call per finish, linked to run, step and agency');

select results_eq($$ select status::text, attempt from worker_claim_step((select run1 from rx), 'spec:strategy', 'strategy', '{}', 'Do strategy') $$,
  $$ values ('running'::text, 1) $$, 'a specialist step is created on claim');
select results_eq($$ select task, agent_key from run_steps where run_id = (select run1 from rx) and step_key = 'spec:strategy' $$, $$ values ('Do strategy'::text, 'strategy'::text) $$, 'claim stores task and agent');
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'spec:strategy'), 'failed', null, null, 'credits',
  'strategy', 1, 'm/x', 1, 1, 0.001, 10, 'credits') $$, 'finish a step failed with a final error');
select results_eq($$ select status::text, attempt from worker_claim_step((select run1 from rx), 'spec:strategy', 'strategy', '{}', 'Do strategy') $$,
  $$ values ('failed'::text, 1) $$, 'a step failed with a final error is not claimed again');

select results_eq($$ select status::text, attempt from worker_claim_step((select run1 from rx), 'spec:seo', 'seo', '{}', 'Do seo') $$,
  $$ values ('running'::text, 1) $$, 'claim spec:seo');
select throws_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'spec:seo'), 'completed', 'n', '{}', null,
  'seo', 1, 'm/x', 1, 1, 0.001, 10, 'BAD OUTCOME') $$, 'P0001', 'GP:invalid_input', 'a finish whose ai_call is invalid raises');
select results_eq($$ select status::text from run_steps where run_id = (select run1 from rx) and step_key = 'spec:seo' $$, $$ values ('running'::text) $$, 'and leaves the step untouched (atomic)');
select results_eq($$ select count(*)::int from ai_calls where run_id = (select run1 from rx) $$, $$ values (4) $$, 'and writes no ai_call');
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'spec:seo'), 'completed', 'Narr', '{"a":1}', null,
  'seo', 2, 'm/x', 7, 8, 0.002, 10, 'ok') $$, 'finish spec:seo completed');
select results_eq($$ select status::text, narrative, data, prompt_version, model, finished_at is not null from run_steps where run_id = (select run1 from rx) and step_key = 'spec:seo' $$,
  $$ values ('completed'::text, 'Narr'::text, '{"a":1}'::jsonb, 2, 'm/x'::text, true) $$, 'completed step stores output and version');
select results_eq($$ select status::text, attempt from worker_claim_step((select run1 from rx), 'spec:seo', 'seo', '{}', 'Do seo') $$,
  $$ values ('completed'::text, 1) $$, 'a completed step is returned unchanged');
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'spec:seo'), 'completed', 'Again', '{}', null,
  'seo', 2, 'm/x', 1, 1, 0.001, 10, 'ok') $$, 'a late finish on a completed step is accepted');
select results_eq($$ select narrative, status::text, cost_usd from run_steps where run_id = (select run1 from rx) and step_key = 'spec:seo' $$,
  $$ values ('Narr'::text, 'completed'::text, 0.003::numeric) $$, 'the stored output is kept, but the late call is billed to the step');
select results_eq($$ select status::text from worker_claim_step((select run1 from rx), 'spec:cro', 'cro', '{}', 'Do cro') $$, $$ values ('running'::text) $$, 'claim spec:cro');
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'spec:cro'), 'failed', null, null, 'cost_ceiling',
  'cro', null, null, 0, 0, 0, 0, 'cost_ceiling') $$, 'finishing without a model call');
select results_eq($$ select status::text, error_code from run_steps where run_id = (select run1 from rx) and step_key = 'spec:cro' $$, $$ values ('failed'::text, 'cost_ceiling'::text) $$, 'step failed with cost_ceiling');
select results_eq($$ select count(*)::int from ai_calls where run_id = (select run1 from rx) $$, $$ values (6) $$, 'a finish without a model writes no ai_call (the late finish wrote one)');

-- Worker: run updates -------------------------------------------------------
select throws_ok($$ select worker_update_run((select run1 from rx), '{"status":"completed","qa_verdict":"pass"}') $$, 'P0001', 'GP:invalid_input',
  'a run cannot complete while a step is not completed');
select lives_ok($$ select worker_update_run((select run1 from rx), jsonb_build_object('agency_id', (select agency_b from fx), 'status', 'running', 'plan', '{"x":1}'::jsonb)) $$,
  'update with a non-whitelisted key');
select results_eq($$ select agency_id, status::text, plan from runs where id = (select run1 from rx) $$,
  $$ select agency_a, 'running'::text, '{"x":1}'::jsonb from fx $$, 'only whitelisted columns change');
select throws_ok($$ select worker_update_run((select run1 from rx), '{"status":"bogus"}') $$, 'P0001', 'GP:invalid_input', 'a bad status is invalid input');

select results_eq($$ select status::text, attempt from worker_claim_step((select run2 from rx), 'qa', 'qa_reviewer', '{}', null) $$,
  $$ values ('running'::text, 1) $$, 'claim qa on run 2');
select throws_ok($$ select worker_update_run((select run2 from rx), '{"status":"completed","qa_verdict":"pass"}') $$, 'P0001', 'GP:invalid_input',
  'completion refused while the qa step is running');
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run2 from rx) and step_key = 'qa'), 'completed', 's', '{}', null,
  'qa_reviewer', 1, 'm/x', 1, 1, 0.001, 10, 'ok') $$, 'finish qa');
select throws_ok($$ select worker_update_run((select run2 from rx), '{"status":"completed","qa_verdict":"needs_revision"}') $$, 'P0001', 'GP:invalid_input',
  'completion refused unless QA passed');
select lives_ok($$ select worker_update_run((select run2 from rx), '{"status":"completed","qa_verdict":"pass","finished_at":"2026-11-23T00:00:00Z"}') $$,
  'a run with all steps completed and a QA pass completes');
select throws_ok($$ select worker_update_run((select run2 from rx), '{"status":"running"}') $$, 'P0001', 'GP:invalid_input', 'a finished run never changes status again');
select throws_ok($$ select * from worker_claim_step((select run2 from rx), 'extra', 'seo', '{}', null) $$, 'P0001', 'GP:invalid_input', 'no claim on a finished run');
select results_eq($$ select coalesce(sum(cost_usd), 0) from ai_calls where run_id = (select run1 from rx) $$, $$ values (0.034::numeric) $$, 'run cost is the sum of its ai_calls');
select tests.clear_authentication();

-- Cancelling ----------------------------------------------------------------
select tests.authenticate_service();
select results_eq($$ select status::text from worker_claim_step((select run1 from rx), 'consolidate', 'director_consolidate', '{}', null) $$,
  $$ values ('running'::text) $$, 'claim consolidate');
select tests.clear_authentication();
select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select cancel_run((select run1 from rx)) $$, 'strategist cancels a running run');
select results_eq($$ select step_key, status::text from run_steps where run_id = (select run1 from rx) and step_key in ('consolidate', 'spec:seo') order by step_key $$,
  $$ values ('consolidate'::text, 'cancelled'::text), ('spec:seo', 'completed') $$, 'running steps are cancelled, completed ones kept');
select results_eq($$ select status::text, finished_at is not null from runs where id = (select run1 from rx) $$, $$ values ('cancelled'::text, true) $$, 'run is cancelled');
select throws_ok($$ select cancel_run((select run1 from rx)) $$, 'P0001', 'GP:invalid_input', 'a cancelled run cannot be cancelled again');
select tests.clear_authentication();
select tests.authenticate_service();
select lives_ok($$ select worker_finish_step((select id from run_steps where run_id = (select run1 from rx) and step_key = 'consolidate'), 'completed', 'late', '{}', null,
  'director_consolidate', 1, 'm/x', 2, 2, 0.004, 10, 'ok') $$, 'an in-flight call finishing after a cancel is still billed');
select results_eq($$ select status::text, narrative, cost_usd from run_steps where run_id = (select run1 from rx) and step_key = 'consolidate' $$,
  $$ values ('cancelled'::text, null::text, 0.004::numeric) $$, 'the cancelled step keeps its status but records the cost');
select throws_ok($$ select * from worker_claim_step((select run1 from rx), 'qa', 'qa_reviewer', '{}', null) $$, 'P0001', 'GP:invalid_input', 'no claim on a cancelled run');
select tests.clear_authentication();
select isnt_empty($$ select 1 from audit_events where action = 'run.cancelled' $$, 'run.cancelled is audited');

-- Waiting and answering -------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select start_run((select client_a1 from fx), 'custom', 'en', 'Ask', '{}');
select tests.clear_authentication();
create temp table wx as select id as run3 from runs where client_id = '00000000-0000-0000-0000-0000000ca001' and type_key = 'custom';
grant select on wx to authenticated, service_role;
select tests.authenticate_service();
select lives_ok($$ select worker_update_run((select run3 from wx), '{"status":"waiting_for_input","questions":["Budget?"]}') $$, 'worker sets waiting_for_input');
select lives_ok($$ select worker_set_wait((select run3 from wx), 'waitpoint_x') $$, 'worker stores the wait token');
select tests.clear_authentication();

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select answer_run((select run3 from wx), '["a"]') $$, 'P0001', 'GP:not_allowed', 'viewer cannot answer');
select tests.clear_authentication();
select tests.authenticate_as(strat_a1) from fx;
select throws_ok($$ select answer_run((select run3 from wx), '"a"') $$, 'P0001', 'GP:invalid_input', 'answers must be an array');
select throws_ok($$ select answer_run((select run3 from wx), '["a","b"]') $$, 'P0001', 'GP:invalid_input', 'one answer per question');
select throws_ok($$ select answer_run((select run3 from wx), jsonb_build_array(repeat('x', 2001))) $$, 'P0001', 'GP:invalid_input', 'an answer over 2000 characters is rejected');
select throws_ok($$ select answer_run((select run3 from wx), '[1]') $$, 'P0001', 'GP:invalid_input', 'answers must be strings');
select results_eq($$ select answer_run((select run3 from wx), '["About 5k"]') $$, $$ values ('waitpoint_x'::text) $$, 'answering returns the wait token');
select results_eq($$ select status::text, answers from runs where id = (select run3 from wx) $$, $$ values ('running'::text, '["About 5k"]'::jsonb) $$, 'answers stored and run resumes');
select throws_ok($$ select answer_run((select run3 from wx), '["again"]') $$, 'P0001', 'GP:invalid_input', 'a second answer is refused');
select tests.clear_authentication();
select is_empty($$ select 1 from private.run_waits where run_id = (select run3 from wx) $$, 'the wait row is consumed');

-- Admin: deliverable types ----------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select admin_update_deliverable_type('paid_ads', '{paid_media}', true) $$, 'P0001', 'GP:not_allowed', 'agency owner cannot edit deliverable types');
select tests.clear_authentication();
select tests.authenticate_as(padmin) from fx;
select throws_ok($$ select admin_update_deliverable_type('paid_ads', '{growth_hacker}', true) $$, 'P0001', 'GP:invalid_input', 'unknown core agent rejected');
select throws_ok($$ select admin_update_deliverable_type('paid_ads', '{qa_reviewer}', true) $$, 'P0001', 'GP:invalid_input', 'non-specialist core agent rejected');
select throws_ok($$ select admin_update_deliverable_type('paid_ads', '{seo,seo}', true) $$, 'P0001', 'GP:invalid_input', 'duplicate core agent rejected');
select throws_ok($$ select admin_update_deliverable_type('nope', '{}', true) $$, 'P0001', 'GP:not_found', 'unknown type');
select lives_ok($$ select admin_update_deliverable_type('paid_ads', '{paid_media,creative,cro}', true) $$, 'platform admin edits core agents');
select results_eq($$ select core_agents from deliverable_types where key = 'paid_ads' $$, $$ values ('{paid_media,creative,cro}'::text[]) $$, 'core agents saved');
select tests.clear_authentication();
select isnt_empty($$ select 1 from audit_events where action = 'deliverable_type.updated' $$, 'deliverable_type.updated is audited');

-- Digests -------------------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select request_digest('document', (select doc_parsed from fx)) $$, 'editor requests a document digest');
select lives_ok($$ select request_digest('data_file', (select file_parsed from fx)) $$, 'editor requests a data-file digest');
select throws_ok($$ select request_digest('document', (select doc_pending from fx)) $$, 'P0001', 'GP:invalid_input', 'unparsed document refused');
select throws_ok($$ select request_digest('photo', (select doc_parsed from fx)) $$, 'P0001', 'GP:invalid_input', 'unknown kind refused');
select throws_ok($$ select request_digest('document', gen_random_uuid()) $$, 'P0001', 'GP:not_found', 'unknown document');
select results_eq($$ select count(*)::int, count(*) filter (where status = 'pending')::int from digests $$, $$ values (2, 2) $$, 'two pending digests');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select request_digest('document', (select doc_parsed from fx)) $$, 'P0001', 'GP:not_allowed', 'viewer cannot request a digest');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is_empty($$ select 1 from digests $$, 'other agency sees no digests');
select throws_ok($$ select request_digest('document', (select doc_parsed from fx)) $$, 'P0001', 'GP:not_allowed', 'other agency cannot request a digest');
select tests.clear_authentication();
select tests.authenticate_service();
select lives_ok($$ select worker_record_digest((select id from digests where document_id = (select doc_parsed from fx)), 'ok',
  '[{"text":"f"}]', 'en', 'm/x', null, 3, 4, 0.0005, 20) $$, 'worker records a digest');
select results_eq($$ select status, facts, language from digests where document_id = (select doc_parsed from fx) $$,
  $$ values ('ok'::text, '[{"text":"f"}]'::jsonb, 'en'::text) $$, 'digest stored');
select results_eq($$ select count(*)::int from ai_calls where purpose = 'digest' and agency_id = (select agency_a from fx) and client_id = (select client_a1 from fx) $$,
  $$ values (1) $$, 'digest call logged');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select isnt_empty($$ select 1 from digests where status = 'ok' $$, 'viewer reads digests');
select isnt_empty($$ select 1 from run_steps $$, 'viewer reads run steps');
select is_empty($$ select 1 from ai_calls $$, 'agency users never read ai_calls');
select tests.clear_authentication();

select * from finish();
rollback;
