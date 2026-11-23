begin;
select plan(29);

create temp table fx as select
  tests.create_user('sl-owner@x.com') as owner_a,
  tests.create_user('sl-strat@x.com') as strat_a,
  tests.create_user('sl-other@x.com') as strat_other,
  tests.create_user('sl-viewer@x.com') as viewer_a,
  tests.create_user('sl-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000c1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000c2001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000cca01'::uuid as client_a,
  '00000000-0000-0000-0000-0000000ccb01'::uuid as client_b,
  '00000000-0000-0000-0000-0000000ca001'::uuid as run_pass,
  '00000000-0000-0000-0000-0000000ca002'::uuid as run_revise,
  '00000000-0000-0000-0000-0000000ca003'::uuid as run_blocked,
  '00000000-0000-0000-0000-0000000ca004'::uuid as run_b;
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
  select client_a, agency_a, 'Sahel Dental', owner_a from fx union all
  select client_b, agency_b, 'B', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a, strat_a, agency_a from fx union all
  select client_a, viewer_a, agency_a from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, counts_toward_usage, cost_ceiling_usd)
  select run_pass, agency_a, client_a, 'custom', 'en', 'completed'::run_status, 'pass'::qa_verdict,
         '{"narrative":"Original text","data":{"narrative":"Original text","data":{"metrics":[]}}}'::jsonb, false, 2 from fx union all
  select run_revise, agency_a, client_a, 'custom', 'en', 'needs_revision'::run_status, 'needs_revision'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx union all
  select run_blocked, agency_a, client_a, 'custom', 'en', 'blocked'::run_status, 'blocked'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx union all
  select run_b, agency_b, client_b, 'custom', 'en', 'completed'::run_status, 'pass'::qa_verdict, '{"narrative":"B secret","data":{}}'::jsonb, false, 2 from fx;
insert into run_steps(run_id, agency_id, client_id, step_key, agent_key, status, narrative, cost_usd)
  select run_pass, agency_a, client_a, 'spec:strategy', 'strategy', 'completed'::step_status, 'Strategy appendix', 0.5 from fx;
insert into report_versions(run_id, agency_id, client_id, version, narrative, data)
  select run_pass, agency_a, client_a, 2, 'Edited text', '{"metrics":[]}'::jsonb from fx;

-- No brand kit yet ---------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select create_share_link((select run_pass from fx), 1, false, null, false) $$, 'P0001', 'GP:brand_kit_missing', 'sharing needs a brand kit');
select tests.clear_authentication();
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;

-- Creating links -----------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
create temp table tok(t text);
grant all on tok to authenticated, anon;
insert into tok select create_share_link((select run_pass from fx), 1, false, null, false);
select is((select char_length(t) from tok), 64, 'a link token has 64 characters');
select throws_ok($$ select create_share_link((select run_pass from fx), 3, false, null, false) $$, 'P0001', 'GP:invalid_input', 'a version that does not exist is refused');
select throws_ok($$ select create_share_link((select run_pass from fx), 1, false, now() - interval '1 day', false) $$, 'P0001', 'GP:invalid_input', 'a past expiry is refused');
select throws_ok($$ select create_share_link((select run_pass from fx), 1, false, now() + interval '400 days', false) $$, 'P0001', 'GP:invalid_input', 'an expiry beyond a year is refused');
select throws_ok($$ select create_share_link((select run_revise from fx), 1, false, null, false) $$, 'P0001', 'GP:share_needs_override', 'a report that needs revision needs an explicit override');
select lives_ok($$ select create_share_link((select run_revise from fx), 1, false, null, true) $$, 'the override is accepted');
select throws_ok($$ select create_share_link((select run_blocked from fx), 1, false, null, true) $$, 'P0001', 'GP:share_blocked', 'a blocked report can never be shared, even with an override');
select throws_ok($$ select create_share_link((select run_b from fx), 1, false, null, false) $$, 'P0001', 'GP:not_allowed', 'not for another agency''s report');
select throws_ok($$ insert into share_links(run_id, agency_id, client_id, token, version) select run_pass, agency_a, client_a, repeat('a', 64), 1 from fx $$, '42501', null, 'no direct insert');
select is((select count(*)::int from share_links), 2, 'the strategist reads their links');
select tests.clear_authentication();

select is((select count(*)::int from audit_events where action = 'share.qa_override' and agency_id = (select agency_a from fx)), 1, 'an override is written to the audit log');

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select create_share_link((select run_pass from fx), 1, false, null, false) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot share');
select is((select count(*)::int from share_links), 0, 'a viewer cannot read the link tokens');
select tests.clear_authentication();
select tests.authenticate_as(strat_other) from fx;
select throws_ok($$ select create_share_link((select run_pass from fx), 1, false, null, false) $$, 'P0001', 'GP:not_allowed', 'an unassigned strategist cannot share');
select tests.clear_authentication();

-- The public door -----------------------------------------------------------
select tests.authenticate_anon();
select is((select get_shared_report((select t from tok)) -> 'brand' ->> 'display_name'), 'Nile Studio', 'anyone with the token reads the report with the agency brand');
select is((select get_shared_report((select t from tok)) ->> 'narrative'), 'Original text', 'version 1 text is served');
select is((select get_shared_report((select t from tok)) ->> 'client_name'), 'Sahel Dental', 'the client name is shown');
select ok(not (select get_shared_report((select t from tok)) ?| array['cost', 'qa', 'qa_verdict', 'steps', 'brief', 'plan']), 'no cost, QA or internals in the answer');
select is((select jsonb_array_length(get_shared_report((select t from tok)) -> 'appendices')), 0, 'appendices are off by default');
select is((select get_shared_report('nope')), null::jsonb, 'a malformed token returns nothing');
select is((select get_shared_report(repeat('0', 64))), null::jsonb, 'an unknown token returns nothing');
select throws_ok($$ select * from share_links $$, '42501', null, 'anon cannot read the table');
select tests.clear_authentication();

-- Revoking, versions, appendices, expiry -------------------------------------------
select tests.authenticate_as(strat_a) from fx;
create temp table tok2(t text);
grant all on tok2 to authenticated, anon;
insert into tok2 select create_share_link((select run_pass from fx), 2, true, now() + interval '1 day', false);
select lives_ok($$ select revoke_share_link((select id from share_links where token = (select t from tok))) $$, 'the link is revoked');
select tests.clear_authentication();
select tests.authenticate_anon();
select is((select get_shared_report((select t from tok))), null::jsonb, 'a revoked link returns nothing');
select is((select get_shared_report((select t from tok2)) ->> 'narrative'), 'Edited text', 'a link can point at an edited version');
select is((select get_shared_report((select t from tok2)) -> 'appendices' -> 0 ->> 'agent'), 'strategy', 'appendices appear when chosen');
select tests.clear_authentication();
update share_links set expires_at = now() - interval '1 minute' where token = (select t from tok2);
select tests.authenticate_anon();
select is((select get_shared_report((select t from tok2))), null::jsonb, 'an expired link returns nothing');
select tests.clear_authentication();
select is((select open_count from share_links where token = (select t from tok2)), 2, 'opens are counted only when the report was served');

select * from finish();
rollback;
