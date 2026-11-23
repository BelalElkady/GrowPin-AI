begin;
select plan(57);

-- Keep rows left by e2e runs out of the way: leased far into the future, they are never claimed.
update runs set lease_until = now() + interval '1 day';
update digests set lease_until = now() + interval '1 day';

create temp table fx as select
  tests.create_user('q-ownerA@x.com') as owner_a,
  tests.create_user('q-ownerB@x.com') as owner_b,
  tests.create_user('q-ownerC@x.com') as owner_c,
  '00000000-0000-0000-0000-0000000aa701'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000bb701'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000cc701'::uuid as agency_c,
  '00000000-0000-0000-0000-0000000ca701'::uuid as client_a,
  '00000000-0000-0000-0000-0000000cb701'::uuid as client_b,
  '00000000-0000-0000-0000-0000000cc702'::uuid as client_c,
  '00000000-0000-0000-0000-0000000a0001'::uuid as a1,
  '00000000-0000-0000-0000-0000000a0002'::uuid as a2,
  '00000000-0000-0000-0000-0000000a0003'::uuid as a3,
  '00000000-0000-0000-0000-0000000a0004'::uuid as a4,
  '00000000-0000-0000-0000-0000000a0005'::uuid as a5,
  '00000000-0000-0000-0000-0000000a0006'::uuid as a6,
  '00000000-0000-0000-0000-0000000b0001'::uuid as b1,
  '00000000-0000-0000-0000-0000000c0001'::uuid as w1,
  '00000000-0000-0000-0000-0000000c0002'::uuid as h1,
  '00000000-0000-0000-0000-0000000c0003'::uuid as h2,
  '00000000-0000-0000-0000-0000000dd701'::uuid as doc1;
grant select on fx to authenticated, service_role;

insert into agencies(id, name, created_by)
  select agency_a, 'QA', owner_a from fx union all
  select agency_b, 'QB', owner_b from fx union all
  select agency_c, 'QC', owner_c from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_b, owner_b, 'owner' from fx union all
  select agency_c, owner_c, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a, agency_a, 'CA', owner_a from fx union all
  select client_b, agency_b, 'CB', owner_b from fx union all
  select client_c, agency_c, 'CC', owner_c from fx;
-- Plans: every agency here is on pilot (2 concurrent runs).
insert into agency_plan_grants(agency_id, plan_key, reason)
  select agency_a, 'pilot', 't' from fx union all select agency_b, 'pilot', 't' from fx union all select agency_c, 'pilot', 't' from fx;
-- Runs, oldest first. Inserted directly as postgres (no RPC), with fixed creation times.
insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, created_at)
  select a1, agency_a, client_a, 'custom', 'en', 2, now() - interval '10 minutes' from fx union all
  select a2, agency_a, client_a, 'custom', 'en', 2, now() - interval '9 minutes' from fx union all
  select b1, agency_b, client_b, 'custom', 'en', 2, now() - interval '8 minutes' from fx union all
  select a3, agency_a, client_a, 'custom', 'en', 2, now() - interval '7 minutes' from fx;

-- Claiming ---------------------------------------------------------------------
select tests.authenticate_service();
select is((select run_id from worker_claim_run(120)), (select a1 from fx), 'the oldest queued run is claimed first');
select is((select run_id from worker_claim_run(120)), (select a2 from fx), 'then the next one');
select is((select run_id from worker_claim_run(120)), (select b1 from fx), 'an agency with 2 leased runs is skipped');
select is((select run_id from worker_claim_run(120)), null::uuid, 'nothing else is claimable');
select ok((select lease_until > now() + interval '100 seconds' from runs where id = (select a1 from fx)), 'a claim sets the lease');

select is(worker_release_run((select a1 from fx), (select lease_token from runs where id = (select a1 from fx)), 30, false), null::text, 'a delayed release returns no failure');
select results_eq($$ select lease_until is null, not_before > now(), pauses from runs where id = (select a1 from fx) $$,
  $$ values (true, true, 1) $$, 'a delayed release clears the lease, sets not_before and counts a pause');
select is((select run_id from worker_claim_run(120)), (select a3 from fx), 'a delayed run is skipped; the agency has a free slot for a3');
select is((select run_id from worker_claim_run(120)), null::uuid, 'nothing claimable while a1 is delayed and A is full');
select tests.clear_authentication();

update runs set not_before = now() - interval '1 second' where id = (select a1 from fx);
select tests.authenticate_service();
select is(worker_release_run((select a3 from fx), (select lease_token from runs where id = (select a3 from fx)), 0, false), null::text, 'release without delay');
select is((select run_id from worker_claim_run(120)), (select a1 from fx), 'a run whose delay has passed is claimable again');
select tests.clear_authentication();

-- A release with a stale token (a pass that lost its lease) changes nothing.
select tests.authenticate_service();
select is(worker_release_run((select a1 from fx), gen_random_uuid(), 30, true), null::text, 'a stale release returns nothing');
select results_eq($$ select lease_until > now(), lease_token is not null, crashes from runs where id = (select a1 from fx) $$,
  $$ values (true, true, 0) $$, 'and leaves the current lease and counters alone');
select tests.clear_authentication();

-- A crashed worker: its lease expires and the run is claimed again.
update runs set lease_until = now() - interval '1 second' where id = (select a2 from fx);
select tests.authenticate_service();
select is((select run_id from worker_claim_run(120)), (select a2 from fx), 'an expired lease is reclaimed');
select tests.clear_authentication();

-- Renewing ---------------------------------------------------------------------
update runs set lease_until = now() - interval '1 second' where id = (select b1 from fx);
select tests.authenticate_service();
select is(worker_renew_run((select b1 from fx), (select lease_token from runs where id = (select b1 from fx)), 120), false, 'renewing an expired lease reports it lost');
select ok((select lease_until < now() from runs where id = (select b1 from fx)), 'does not revive it');
select is(worker_renew_run((select a1 from fx), gen_random_uuid(), 600), false, 'renewing with another token is refused');
select is(worker_renew_run((select a1 from fx), (select lease_token from runs where id = (select a1 from fx)), 600), true, 'renewing a held lease with its token');
select ok((select lease_until > now() + interval '500 seconds' from runs where id = (select a1 from fx)), 'extends it');
select tests.clear_authentication();

-- Stalled and crashing runs --------------------------------------------------------
insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, created_at)
  select a4, agency_a, client_a, 'custom', 'en', 2, now() from fx union all
  select a5, agency_a, client_a, 'custom', 'en', 2, now() from fx union all
  select a6, agency_a, client_a, 'custom', 'en', 2, now() from fx;
select tests.authenticate_service();
select is((select count(*)::int from (select worker_release_run((select a4 from fx), (select lease_token from runs where id = (select a4 from fx)), 1, false) r from generate_series(1, 39)) x where r is not null), 0,
  '39 delayed releases do not fail the run');
select is(worker_release_run((select a4 from fx), (select lease_token from runs where id = (select a4 from fx)), 1, false), 'stalled', 'the 40th fails it as stalled');
select results_eq($$ select status::text, error_code from runs where id = (select a4 from fx) $$, $$ values ('failed'::text, 'stalled'::text) $$, 'run failed with stalled');
select is(worker_release_run((select a5 from fx), (select lease_token from runs where id = (select a5 from fx)), 1, true), null::text, 'first crash');
select is(worker_release_run((select a5 from fx), (select lease_token from runs where id = (select a5 from fx)), 1, true), null::text, 'second crash');
select is(worker_release_run((select a5 from fx), (select lease_token from runs where id = (select a5 from fx)), 1, true), 'worker_error', 'third crash fails the run');
select results_eq($$ select status::text, error_code from runs where id = (select a5 from fx) $$, $$ values ('failed'::text, 'worker_error'::text) $$, 'run failed with worker_error');
select is(worker_release_run((select a4 from fx), (select lease_token from runs where id = (select a4 from fx)), 1, true), null::text, 'releasing a finished run changes nothing');
select lives_ok($$ select worker_release_run((select a6 from fx), (select lease_token from runs where id = (select a6 from fx)), 1, false), worker_release_run((select a6 from fx), (select lease_token from runs where id = (select a6 from fx)), 1, true) $$, 'a pause and a crash on a6');
select lives_ok($$ select worker_update_run((select a6 from fx), '{"status":"running"}') $$, 'a6 changes status');
select results_eq($$ select pauses, crashes from runs where id = (select a6 from fx) $$, $$ values (0, 0) $$, 'a status change resets pauses and crashes');
select tests.clear_authentication();

-- Waiting runs are never held; answering makes them claimable -------------------------
insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, status, questions, created_at)
  select w1, agency_c, client_c, 'custom', 'en', 2, 'waiting_for_input'::run_status, '["Q?"]'::jsonb, now() - interval '1 hour' from fx;
select tests.authenticate_service();
select is_empty($$ select 1 from (select c.run_id from generate_series(1, 10) g, lateral worker_claim_run(120) c) x where x.run_id = (select w1 from fx) $$,
  'a waiting run is never claimed');
select tests.clear_authentication();
select tests.authenticate_as(owner_c) from fx;
select lives_ok($$ select answer_run((select w1 from fx), '["A!"]') $$, 'an editor answers');
select tests.clear_authentication();
select tests.authenticate_service();
select is((select run_id from worker_claim_run(120)), (select w1 from fx), 'an answered run is claimed');
select tests.clear_authentication();

-- Housekeeping -----------------------------------------------------------------------
insert into runs(id, agency_id, client_id, type_key, language, cost_ceiling_usd, status, questions, created_at, updated_at)
  select h1, agency_c, client_c, 'custom', 'en', 2, 'waiting_for_input'::run_status, '["Q?"]'::jsonb, now() - interval '9 days', now() - interval '8 days' from fx union all
  select h2, agency_c, client_c, 'custom', 'en', 2, 'waiting_for_input'::run_status, '["Q?"]'::jsonb, now() - interval '7 days', now() - interval '6 days' from fx;
insert into client_documents(id, agency_id, client_id, file_name, storage_path, parse_status, text_content, uploaded_by)
  select doc1, agency_c, client_c, 'q.txt', 'x/queue-test-doc', 'parsed', 'hello', owner_c from fx;
select tests.authenticate_as(owner_c) from fx;
select lives_ok($$ select request_digest('document', (select doc1 from fx)) $$, 'request a digest');
select tests.clear_authentication();
select tests.authenticate_service();
select is((worker_housekeeping() ->> 'expired_runs')::int, 1, 'housekeeping cancels one run waiting over 7 days');
select results_eq($$ select id, status::text, error_code from runs where id in ((select h1 from fx), (select h2 from fx)) order by created_at $$,
  $$ select h1, 'cancelled'::text, 'no_answer'::text from fx union all select h2, 'waiting_for_input'::text, null::text from fx $$,
  'only the run waiting over 7 days is cancelled');

-- Digests ------------------------------------------------------------------------------
select results_eq($$ select digest_id, attempt, lease_token is not null from worker_claim_digest(120) $$, $$ select (select id from digests where document_id = (select doc1 from fx)), 1, true $$,
  'a pending digest is claimed as attempt 1 with a lease token');
select is(worker_renew_digest((select id from digests where document_id = (select doc1 from fx)), gen_random_uuid(), 600), false, 'renewing a digest with another token is refused');
select is(worker_renew_digest((select id from digests where document_id = (select doc1 from fx)), (select lease_token from digests where document_id = (select doc1 from fx)), 600), true, 'renewing a digest with its token');
select lives_ok($$ select worker_release_digest((select id from digests where document_id = (select doc1 from fx)), gen_random_uuid(), 0) $$, 'a stale digest release');
select ok((select lease_until > now() from digests where document_id = (select doc1 from fx)), 'leaves the digest lease alone');
select is_empty($$ select 1 from worker_claim_digest(120) $$, 'a leased digest is not claimed again');
select lives_ok($$ select worker_release_digest((select id from digests where document_id = (select doc1 from fx)), (select lease_token from digests where document_id = (select doc1 from fx)), 30) $$, 'release with a delay');
select is_empty($$ select 1 from worker_claim_digest(120) $$, 'a delayed digest is not claimed yet');
select tests.clear_authentication();
update digests set lease_until = now() - interval '1 second' where document_id = (select doc1 from fx);
select tests.authenticate_service();
select results_eq($$ select attempt from worker_claim_digest(120) $$, $$ values (2) $$, 'an expired lease is claimed as attempt 2');
select tests.clear_authentication();
update digests set attempts = 3, lease_until = now() - interval '1 second' where document_id = (select doc1 from fx);
select tests.authenticate_service();
select is_empty($$ select 1 from worker_claim_digest(120) $$, 'a digest out of attempts is not claimed');
select is((worker_housekeeping() ->> 'failed_digests')::int, 1, 'housekeeping fails it');
select results_eq($$ select status, error_code from digests where document_id = (select doc1 from fx) $$, $$ values ('failed'::text, 'worker_error'::text) $$, 'digest failed with worker_error');
select tests.clear_authentication();
select tests.authenticate_as(owner_c) from fx;
select lives_ok($$ select request_digest('document', (select doc1 from fx)) $$, 'requesting again');
select results_eq($$ select status, attempts, lease_until is null from digests where document_id = (select doc1 from fx) $$, $$ values ('pending'::text, 0, true) $$, 'resets attempts and lease');

-- Access -------------------------------------------------------------------------------
select throws_ok($$ select worker_claim_run(120) $$, '42501', null, 'authenticated cannot claim runs');
select throws_ok($$ select worker_housekeeping() $$, '42501', null, 'authenticated cannot run housekeeping');
select throws_ok($$ select * from worker_claim_digest(120) $$, '42501', null, 'authenticated cannot claim digests');
select throws_ok($$ select worker_renew_run(gen_random_uuid(), gen_random_uuid(), 120) $$, '42501', null, 'authenticated cannot renew runs');
select throws_ok($$ select worker_release_run(gen_random_uuid(), gen_random_uuid(), 0, false) $$, '42501', null, 'authenticated cannot release runs');
select throws_ok($$ select worker_renew_digest(gen_random_uuid(), gen_random_uuid(), 120) $$, '42501', null, 'authenticated cannot renew digests');
select throws_ok($$ select worker_release_digest(gen_random_uuid(), gen_random_uuid(), 0) $$, '42501', null, 'authenticated cannot release digests');
select tests.clear_authentication();

select * from finish();
rollback;
