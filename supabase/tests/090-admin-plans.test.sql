begin;
select plan(33);

create temp table fx as select
  tests.create_user('ap-admin@x.com') as padmin,
  tests.create_user('ap-ownerA@x.com') as owner_a,
  '00000000-0000-0000-0000-0000000a9001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000a9101'::uuid as client_a;
grant select on fx to authenticated, anon, service_role;
insert into platform_admins(user_id) select padmin from fx;
insert into agencies(id, name, created_by) select agency_a, 'Statistics Agency', owner_a from fx;
insert into agency_members(agency_id, user_id, role) select agency_a, owner_a, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'SECRET-CLIENT-NAME', owner_a from fx;

-- Access ---------------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select admin_save_plan('starter', 'S', 'S', 30, 5, 3, 1, true) $$, 'P0001', 'GP:not_allowed', 'an agency owner cannot save a plan');
select throws_ok($$ select admin_grant_plan((select agency_a from fx), 'pilot', 'why', null) $$, 'P0001', 'GP:not_allowed', 'cannot grant a plan');
select throws_ok($$ select admin_revoke_grant(gen_random_uuid()) $$, 'P0001', 'GP:not_allowed', 'cannot revoke a grant');
select throws_ok($$ select * from admin_list_agencies() $$, 'P0001', 'GP:not_allowed', 'cannot list agencies');
select throws_ok($$ select admin_run_stats(30) $$, 'P0001', 'GP:not_allowed', 'cannot read statistics');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select admin_run_stats(30) $$, '42501', null, 'anon is refused');
select tests.clear_authentication();

-- Plans --------------------------------------------------------------------------------------------
select tests.authenticate_as(padmin) from fx;
select lives_ok($$ select admin_save_plan('starter', 'Starter+', 'المبتدئ+', 40, 6, 4, 1, true) $$, 'an admin edits a plan');
select results_eq($$ select name_en, runs_per_month, active_clients, seats from plans where key = 'starter' $$, $$ values ('Starter+'::text, 40, 6, 4) $$, 'and it is saved');
select throws_ok($$ select admin_save_plan('starter', 'S', 'S', 0, 5, 3, 1, true) $$, 'P0001', 'GP:invalid_input', 'zero runs is invalid');
select throws_ok($$ select admin_save_plan('nope', 'S', 'S', 1, 1, 1, 1, true) $$, 'P0001', 'GP:not_found', 'an unknown plan');
select throws_ok($$ select admin_save_plan('starter', '', 'S', 1, 1, 1, 1, true) $$, 'P0001', 'GP:invalid_input', 'an empty name is invalid');
select lives_ok($$ select admin_save_plan('starter', 'Starter', 'المبتدئ', 30, 5, 3, 1, true) $$, 'restore the starter plan');

-- Grants -------------------------------------------------------------------------------------------
select throws_ok($$ select admin_grant_plan((select agency_a from fx), 'nope', 'why', null) $$, 'P0001', 'GP:invalid_input', 'an unknown plan cannot be granted');
select throws_ok($$ select admin_grant_plan((select agency_a from fx), 'pilot', '   ', null) $$, 'P0001', 'GP:invalid_input', 'a reason is required');
select throws_ok($$ select admin_grant_plan((select agency_a from fx), 'pilot', 'why', now() - interval '1 day') $$, 'P0001', 'GP:invalid_input', 'the end date must be in the future');
select throws_ok($$ select admin_grant_plan(gen_random_uuid(), 'pilot', 'why', null) $$, 'P0001', 'GP:not_found', 'an unknown agency');
create temp table gr(id uuid);
grant all on gr to authenticated;
insert into gr select admin_grant_plan((select agency_a from fx), 'agency', 'Pilot partner', now() + interval '30 days');
select results_eq($$ select plan_key, source from admin_list_agencies() where agency_id = (select agency_a from fx) $$, $$ values ('agency'::text, 'grant'::text) $$, 'a grant puts the agency on that plan');
select results_eq($$ select plan_key, source, runs_used, clients_used, seats_used from admin_list_agencies() where agency_id = (select agency_a from fx) $$,
  $$ values ('agency'::text, 'grant'::text, 0, 1, 1) $$, 'the agency list shows the plan and usage');
select throws_ok($$ select admin_grant_plan((select agency_a from fx), 'trial', 'why', null) $$, 'P0001', 'GP:invalid_input', 'the trial cannot be granted');
insert into gr select admin_grant_plan((select agency_a from fx), 'starter', 'Second grant', null);
select results_eq($$ select count(*)::int from agency_plan_grants where agency_id = (select agency_a from fx) and revoked_at is null $$, $$ values (1) $$, 'a new grant replaces the live ones');
select results_eq($$ select plan_key from admin_list_agencies() where agency_id = (select agency_a from fx) $$, $$ values ('starter'::text) $$, 'so the agency is on the newest plan');
create temp table gr2 as select id from agency_plan_grants where agency_id = (select agency_a from fx) and revoked_at is null;
grant all on gr2 to authenticated;
select lives_ok($$ select admin_revoke_grant((select id from gr2)) $$, 'a grant can be revoked');
select results_eq($$ select source from admin_list_agencies() where agency_id = (select agency_a from fx) $$, $$ values ('trial'::text) $$, 'the agency is back on the trial');
select throws_ok($$ select admin_revoke_grant((select id from gr2)) $$, 'P0001', 'GP:not_found', 'a revoked grant cannot be revoked again');
select tests.clear_authentication();
select isnt_empty($$ select 1 from audit_events where action in ('plan.saved') $$, 'saving a plan is audited');
select results_eq($$ select (metadata->>'replaced')::int from audit_events where action = 'plan.granted' and metadata->>'plan' = 'starter' and target_id = (select agency_a::text from fx) $$, $$ values (1) $$, 'and the audit log says how many it replaced');
select results_eq($$ select count(*)::int from audit_events where action in ('plan.granted', 'plan.revoked') and target_id = (select agency_a::text from fx) $$, $$ values (3) $$, 'grants and the revoke are audited');

-- Statistics ---------------------------------------------------------------------------------------
select tests.authenticate_as(padmin) from fx;
select throws_ok($$ select admin_run_stats(5) $$, 'P0001', 'GP:invalid_input', 'only 7, 30 or 90 days');
create temp table s0(j jsonb);
grant all on s0 to authenticated;
insert into s0 select admin_run_stats(30);
select tests.clear_authentication();

insert into runs(id, agency_id, client_id, type_key, language, brief, cost_ceiling_usd, status)
  select gen_random_uuid(), agency_a, client_a, 'custom', 'en', 'SECRET-BRIEF-TEXT', 2, 'running' from fx, generate_series(1, 4);
update runs set status = 'failed', error_code = 'credits' where brief = 'SECRET-BRIEF-TEXT' and id in (select id from runs where brief = 'SECRET-BRIEF-TEXT' limit 1);
update runs set status = 'blocked', qa_verdict = 'blocked' where brief = 'SECRET-BRIEF-TEXT' and status = 'running' and id in (select id from runs where brief = 'SECRET-BRIEF-TEXT' and status = 'running' limit 1);
insert into ai_calls(purpose, agency_id, client_id, run_id, agent_key, model, tokens_in, tokens_out, cost_usd, outcome)
  select 'run_step', agency_a, client_a, (select id from runs where brief = 'SECRET-BRIEF-TEXT' limit 1), 'strategy', 'zz/test-model', 10, 5, 0.25, 'ok' from fx, generate_series(1, 2);

select tests.authenticate_as(padmin) from fx;
create temp table s1(j jsonb);
grant all on s1 to authenticated;
insert into s1 select admin_run_stats(30);
select is((select (j->>'runs_total')::int from s1) - (select (j->>'runs_total')::int from s0), 4, 'four more runs counted');
select is((select (j->'runs_by_status'->>'failed')::int from s1) - coalesce((select (j->'runs_by_status'->>'failed')::int from s0), 0), 1, 'one more failed run');
select is((select (j->>'cost_total')::numeric from s1) - (select (j->>'cost_total')::numeric from s0), 0.5, 'cost adds up');
select results_eq($$ select (e->>'cost')::numeric, (e->>'calls')::int from s1, jsonb_array_elements(j->'cost_by_model') e where e->>'model' = 'zz/test-model' $$, $$ values (0.5::numeric, 2) $$, 'cost by model');
select ok((select j::text from s1) !~ 'SECRET-CLIENT-NAME|SECRET-BRIEF-TEXT', 'the statistics hold no client names or briefs');
select tests.clear_authentication();

select * from finish();
rollback;
