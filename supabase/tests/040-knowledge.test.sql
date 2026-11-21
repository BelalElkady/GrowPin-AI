begin;
select plan(22);

-- Fixture (as postgres) ---------------------------------------------------
create temp table fx as select
  tests.create_user('ownerA@x.com') as owner_a,
  tests.create_user('strat1@x.com') as strat_a1,
  tests.create_user('strat2@x.com') as strat_a2,
  tests.create_user('viewerA@x.com') as viewer_a,
  tests.create_user('ownerB@x.com') as owner_b,
  '00000000-0000-0000-0000-00000000a001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000000b001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000ca001'::uuid as client_a1,
  '00000000-0000-0000-0000-0000000cb001'::uuid as client_b1;
grant select on fx to authenticated, anon;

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

-- Editor writes -----------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"Retail"', 'client_provided') $$, 'assigned strategist sets a fact');
select results_eq($$ select value from client_facts where client_id = (select client_a1 from fx) and field = 'industry' $$, $$ values ('"Retail"'::jsonb) $$, 'fact value stored');
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"Fashion"', 'verified') $$, 'setting again upserts');
select results_eq($$ select count(*)::int from client_facts where field = 'industry' $$, $$ values (1) $$, 'upsert keeps one row');
select tests.clear_authentication();

-- Read-only and outsiders -------------------------------------------------
select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"X"', 'verified') $$, 'P0001', 'GP:not_allowed', 'viewer cannot set a fact');
select isnt_empty($$ select 1 from client_facts $$, 'viewer reads facts');
select tests.clear_authentication();

select tests.authenticate_as(strat_a2) from fx;
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"X"', 'verified') $$, 'P0001', 'GP:not_allowed', 'unassigned strategist cannot set a fact');
select is_empty($$ select 1 from client_facts $$, 'unassigned strategist sees no facts');
select tests.clear_authentication();

select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'industry', '"X"', 'verified') $$, 'P0001', 'GP:not_allowed', 'other agency cannot set a fact');
select is_empty($$ select 1 from client_facts $$, 'other agency sees no facts');
select tests.clear_authentication();

-- Validation --------------------------------------------------------------
select tests.authenticate_as(strat_a1) from fx;
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'ai_suggestion') $$, 'P0001', 'GP:invalid_input', 'ai_suggestion cannot be set');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'verified', '{"document_id":"00000000-0000-0000-0000-000000000001"}') $$, 'P0001', 'GP:invalid_input', 'user label rejects a source ref');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'x', '"v"', 'from_document', jsonb_build_object('document_id', gen_random_uuid())) $$, 'P0001', 'GP:invalid_input', 'from_document needs a real document');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'Bad-Key', '"v"', 'verified') $$, '23514', null, 'invalid field key rejected');
select throws_ok($$ select set_client_fact((select client_a1 from fx), 'budget', '"v"', 'missing') $$, '23514', null, 'missing needs a null value');
select lives_ok($$ select set_client_fact((select client_a1 from fx), 'budget', null, 'missing') $$, 'missing with null value is allowed');
select throws_ok($$ insert into client_facts(agency_id, client_id, field, value, source, contributed_by) select agency_a, client_a1, 'y', '"v"', 'verified', strat_a1 from fx $$, '42501', null, 'no direct insert');

-- Clear -------------------------------------------------------------------
select lives_ok($$ select clear_client_fact((select client_a1 from fx), 'industry') $$, 'editor clears a fact');
select is_empty($$ select 1 from client_facts where field = 'industry' $$, 'cleared fact is gone');
select tests.clear_authentication();

-- Audit -------------------------------------------------------------------
select tests.authenticate_as(owner_a) from fx;
select isnt_empty($$ select 1 from audit_events where action = 'fact.set' $$, 'fact.set is audited');
select isnt_empty($$ select 1 from audit_events where action = 'fact.cleared' $$, 'fact.cleared is audited');
select tests.clear_authentication();

-- Anonymous ---------------------------------------------------------------
select tests.authenticate_anon();
select throws_ok($$ select 1 from public.client_facts $$, '42501', null, 'anon denied on client_facts');
select tests.clear_authentication();

select * from finish();
rollback;
