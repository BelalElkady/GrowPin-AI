begin;
select plan(44);

-- Rows left by e2e runs must not be claimed by the concurrency checks below.
update runs set lease_until = now() + interval '1 day';

create temp table fx as select
  tests.create_user('pl-ownerA@x.com') as owner_a,
  tests.create_user('pl-ownerB@x.com') as owner_b,
  tests.create_user('pl-ownerC@x.com') as owner_c,
  tests.create_user('pl-ownerD@x.com') as owner_d,
  tests.create_user('pl-stratD@x.com') as strat_d,
  tests.create_user('pl-ownerP@x.com') as owner_p,
  '00000000-0000-0000-0000-0000000a8001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000b8001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000c8001'::uuid as agency_c,
  '00000000-0000-0000-0000-0000000d8001'::uuid as agency_d,
  '00000000-0000-0000-0000-0000000e8001'::uuid as agency_p,
  '00000000-0000-0000-0000-0000000a8101'::uuid as client_a,
  '00000000-0000-0000-0000-0000000c8101'::uuid as client_c,
  '00000000-0000-0000-0000-0000000d8101'::uuid as client_d,
  '00000000-0000-0000-0000-0000000e8101'::uuid as client_p;
grant select on fx to authenticated, service_role;

insert into agencies(id, name, created_by)
  select agency_a, 'PA', owner_a from fx union all select agency_b, 'PB', owner_b from fx
  union all select agency_c, 'PC', owner_c from fx union all select agency_d, 'PD', owner_d from fx
  union all select agency_p, 'PP', owner_p from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all select agency_b, owner_b, 'owner' from fx
  union all select agency_c, owner_c, 'owner' from fx union all select agency_d, owner_d, 'owner' from fx
  union all select agency_p, owner_p, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a, agency_a, 'CA', owner_a from fx union all select client_c, agency_c, 'CC', owner_c from fx
  union all select client_d, agency_d, 'CD', owner_d from fx union all select client_p, agency_p, 'CP', owner_p from fx;

-- Seeded plans -----------------------------------------------------------------------------------
select results_eq($$ select key, runs_per_month, active_clients, seats, concurrent_runs from plans order by sort_order $$,
  $$ values ('trial'::text, 3, 5, 5, 1), ('starter', 30, 5, 3, 1), ('agency', 150, 25, 10, 2), ('pilot', 1000, 100, 50, 2) $$,
  'four plans with the planned allowances');
select results_eq($$ select trial_days from plans where key = 'trial' $$, $$ values (14) $$, 'the trial lasts 14 days');
select tests.authenticate_as(owner_a) from fx;
select results_eq($$ select count(*)::int from plans $$, $$ values (4) $$, 'an agency user reads the plans');
select is_empty($$ select 1 from agency_plan_grants $$, 'but no plan grants');
select throws_ok($$ insert into plans(key, name_en, name_ar, runs_per_month, active_clients, seats, concurrent_runs) values ('x', 'x', 'x', 1, 1, 1, 1) $$, '42501', null, 'no direct plan writes');
select tests.clear_authentication();

-- Effective plan ---------------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select results_eq($$ select plan_key, source, runs_limit, clients_limit, seats_limit, concurrent_limit from agency_entitlements((select agency_a from fx)) $$,
  $$ values ('trial'::text, 'trial'::text, 3, 5, 5, 1) $$, 'a new agency is on the trial');
select ok((select trial_ends_at between now() + interval '13 days' and now() + interval '14 days 1 minute' from agency_entitlements((select agency_a from fx))), 'the trial ends 14 days after creation');
select throws_ok($$ select * from agency_entitlements((select agency_b from fx)) $$, 'P0001', 'GP:not_allowed', 'another agency''s entitlements are refused');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select * from agency_entitlements((select agency_a from fx)) $$, '42501', null, 'anon cannot read entitlements');
select tests.clear_authentication();

insert into agency_plan_grants(agency_id, plan_key, reason) select agency_p, 'pilot', 'test' from fx;
insert into agency_plan_grants(agency_id, plan_key, reason) select agency_d, 'starter', 'test' from fx;
select tests.authenticate_as(owner_p) from fx;
select results_eq($$ select plan_key, source, concurrent_limit from agency_entitlements((select agency_p from fx)) $$, $$ values ('pilot'::text, 'grant'::text, 2) $$, 'a grant puts the agency on its plan');
select tests.clear_authentication();
update agency_plan_grants set revoked_at = now() where agency_id = (select agency_p from fx);
select tests.authenticate_as(owner_p) from fx;
select results_eq($$ select source from agency_entitlements((select agency_p from fx)) $$, $$ values ('trial'::text) $$, 'a revoked grant falls back to the trial');
select tests.clear_authentication();
update agency_plan_grants set revoked_at = null, starts_at = now() - interval '2 days', ends_at = now() - interval '1 day' where agency_id = (select agency_p from fx);
select tests.authenticate_as(owner_p) from fx;
select results_eq($$ select source from agency_entitlements((select agency_p from fx)) $$, $$ values ('trial'::text) $$, 'an ended grant falls back to the trial');
select tests.clear_authentication();
update agency_plan_grants set starts_at = now() - interval '1 day', ends_at = null where agency_id = (select agency_p from fx);

-- Run limit on the trial ----------------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select start_run((select client_a from fx), 'custom', 'en', 'one', '{}') $$, 'trial run 1');
select lives_ok($$ select start_run((select client_a from fx), 'custom', 'en', 'two', '{}') $$, 'trial run 2');
select lives_ok($$ select start_run((select client_a from fx), 'custom', 'en', 'three', '{}') $$, 'trial run 3');
select throws_ok($$ select start_run((select client_a from fx), 'custom', 'en', 'four', '{}') $$, 'P0001', 'GP:limit_runs', 'the fourth trial run is refused');
select results_eq($$ select runs_used from agency_entitlements((select agency_a from fx)) $$, $$ values (3) $$, 'three runs used');
select throws_ok($$ insert into runs(agency_id, client_id, type_key, language, cost_ceiling_usd, created_by) select agency_a, client_a, 'custom', 'en', 2, owner_a from fx $$, '42501', null, 'a signed-in user cannot insert runs directly');
select tests.clear_authentication();
select lives_ok($$ insert into runs(agency_id, client_id, type_key, language, cost_ceiling_usd) select agency_a, client_a, 'custom', 'en', 2 from fx $$, 'inserts without a signed-in user are not limited');

-- Deleting a client deletes its runs, but not the agency's usage ------------------------------------
create temp table before_delete as select runs_used from private.agency_entitlements((select agency_a from fx));
delete from clients where id = (select client_a from fx);
select is((select count(*)::int from runs where agency_id = (select agency_a from fx)), 0, 'deleting the client removed its runs');
select is((select runs_used from private.agency_entitlements((select agency_a from fx))), (select runs_used from before_delete), 'but the usage count did not change');
select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select create_client((select agency_a from fx), 'Fresh', null) $$, 'a new client can be created');
select throws_ok($$ select start_run((select id from clients where name = 'Fresh' and agency_id = (select agency_a from fx)), 'custom', 'en', 'again', '{}') $$, 'P0001', 'GP:limit_runs', 'and the trial run limit still holds');
select tests.clear_authentication();

-- Trial over --------------------------------------------------------------------------------------
update agencies set created_at = now() - interval '15 days' where id = (select agency_c from fx);
select tests.authenticate_as(owner_c) from fx;
select results_eq($$ select source, runs_limit, clients_limit from agency_entitlements((select agency_c from fx)) $$, $$ values ('none'::text, 0, 5) $$, 'a finished trial without a grant allows no runs');
select throws_ok($$ select start_run((select client_c from fx), 'custom', 'en', 'late', '{}') $$, 'P0001', 'GP:trial_ended', 'starting a run says the trial ended');
select tests.clear_authentication();

-- Paid plan: monthly count, refunds -------------------------------------------------------------------
insert into runs(agency_id, client_id, type_key, language, cost_ceiling_usd, created_at)
  select agency_d, client_d, 'custom', 'en', 2, date_trunc('month', now()) - interval '2 days' from fx, generate_series(1, 10);
insert into runs(agency_id, client_id, type_key, language, cost_ceiling_usd)
  select agency_d, client_d, 'custom', 'en', 2 from fx, generate_series(1, 28);
select tests.authenticate_as(owner_d) from fx;
select results_eq($$ select plan_key, runs_used from agency_entitlements((select agency_d from fx)) $$, $$ values ('starter'::text, 28) $$, 'only this month''s runs count');
select lives_ok($$ select start_run((select client_d from fx), 'custom', 'en', 'n29', '{}') $$, 'run 29 of 30');
select lives_ok($$ select start_run((select client_d from fx), 'custom', 'en', 'n30', '{}') $$, 'run 30 of 30');
select throws_ok($$ select start_run((select client_d from fx), 'custom', 'en', 'n31', '{}') $$, 'P0001', 'GP:limit_runs', 'the 31st run is refused');
select lives_ok($$ select cancel_run((select id from runs where brief = 'n30')) $$, 'cancelling a run that did no specialist work');
select results_eq($$ select counts_toward_usage from runs where brief = 'n30' $$, $$ values (false) $$, 'refunds it');
select lives_ok($$ select start_run((select client_d from fx), 'custom', 'en', 'n31', '{}') $$, 'and a new run can start');
select tests.clear_authentication();

-- Refund rules: failed after specialist work, and blocked, keep counting; failed with none is refunded.
create temp table rr as select gen_random_uuid() as failed_work, gen_random_uuid() as failed_none, gen_random_uuid() as blocked_run;
grant select on rr to authenticated, service_role;
insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, status)
  select failed_work, agency_p, client_p, 'custom', 'en', 2, 'running'::run_status from fx, rr
  union all select failed_none, agency_p, client_p, 'custom', 'en', 2, 'running'::run_status from fx, rr
  union all select blocked_run, agency_p, client_p, 'custom', 'en', 2, 'running'::run_status from fx, rr;
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, attempt)
  select failed_work, agency_p, client_p, 'spec:strategy', 'strategy', 'completed', 1 from fx, rr;
update runs set status = 'failed', error_code = 'credits' where id in (select failed_work from rr union select failed_none from rr);
update runs set status = 'blocked' where id = (select blocked_run from rr);
select results_eq($$ select id = (select failed_work from rr), counts_toward_usage from runs where id in (select failed_work from rr union select failed_none from rr) order by 1 desc $$,
  $$ values (true, true), (false, false) $$, 'failed after a completed specialist keeps counting; failed with none is refunded');
select results_eq($$ select counts_toward_usage from runs where id = (select blocked_run from rr) $$, $$ values (true) $$, 'a blocked run counts');

-- Client limit -----------------------------------------------------------------------------------
select tests.authenticate_as(owner_d) from fx;
select lives_ok($$ select create_client((select agency_d from fx), 'c2', null), create_client((select agency_d from fx), 'c3', null), create_client((select agency_d from fx), 'c4', null), create_client((select agency_d from fx), 'c5', null) $$, 'four more clients make five');
select throws_ok($$ select create_client((select agency_d from fx), 'c6', null) $$, 'P0001', 'GP:limit_clients', 'the sixth client is refused');
select tests.clear_authentication();
select lives_ok($$ insert into clients(agency_id, name, created_by) select agency_d, 'direct', owner_d from fx $$, 'a client inserted without a signed-in user is not limited');

-- Seat limit -------------------------------------------------------------------------------------
insert into agency_members(agency_id, user_id, role) select agency_d, strat_d, 'strategist' from fx;
select tests.authenticate_as(owner_d) from fx;
select lives_ok($$ select invite_member((select agency_d from fx), 'seat1@x.com', 'viewer') $$, 'owner + member + one pending invite = 3 seats');
select throws_ok($$ select invite_member((select agency_d from fx), 'seat2@x.com', 'viewer') $$, 'P0001', 'GP:limit_seats', 'a fourth seat is refused');
select lives_ok($$ select revoke_invitation((select id from invitations where email = 'seat1@x.com')) $$, 'revoking frees the seat');
select lives_ok($$ select invite_member((select agency_d from fx), 'seat2@x.com', 'viewer') $$, 'so another invitation works');
select tests.clear_authentication();
update invitations set expires_at = now() - interval '1 second' where email = 'seat2@x.com';
select tests.authenticate_as(owner_d) from fx;
select lives_ok($$ select invite_member((select agency_d from fx), 'seat3@x.com', 'viewer') $$, 'an expired invitation holds no seat');
select tests.clear_authentication();

-- Concurrency follows the plan -------------------------------------------------------------------------
-- Set every existing run aside (finished runs holding a lease must not count against an agency), then add two runs for the (trial-ended) agency C and three for the pilot agency.
update runs set lease_until = now() + interval '1 day' where lease_until is null or lease_until < now();
insert into runs(agency_id, client_id, type_key, language, cost_ceiling_usd, created_at)
  select agency_c, client_c, 'custom', 'en', 2, now() - interval '3 hours' from fx, generate_series(1, 2);
insert into runs(agency_id, client_id, type_key, language, cost_ceiling_usd, created_at)
  select agency_p, client_p, 'custom', 'en', 2, now() - interval '2 hours' from fx, generate_series(1, 3);
create temp table claimed(run_id uuid);
grant all on claimed to service_role;
select tests.authenticate_service();
insert into claimed select run_id from worker_claim_run(120);
insert into claimed select run_id from worker_claim_run(120);
insert into claimed select run_id from worker_claim_run(120);
insert into claimed select run_id from worker_claim_run(120);
insert into claimed select run_id from worker_claim_run(120);
select is((select count(*)::int from claimed), 3, 'claims lease 1 run for the trial-ended agency and 2 for the pilot agency');
select results_eq($$ select agency_id = (select agency_c from fx), count(*)::int from runs where lease_until between now() and now() + interval '10 minutes' group by 1 order by 1 desc $$,
  $$ values (true, 1), (false, 2) $$, 'one run of the trial agency, two of the pilot agency');
select tests.clear_authentication();

select * from finish();
rollback;
