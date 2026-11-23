begin;
select plan(30);

create temp table fx as select
  tests.create_user('pdf-owner@x.com') as owner_a,
  tests.create_user('pdf-strat@x.com') as strat_a,
  tests.create_user('pdf-viewer@x.com') as viewer_a,
  tests.create_user('pdf-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000d1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000d2001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000dca01'::uuid as client_a,
  '00000000-0000-0000-0000-0000000dcb01'::uuid as client_b,
  '00000000-0000-0000-0000-0000000da001'::uuid as run_pass,
  '00000000-0000-0000-0000-0000000da002'::uuid as run_revise,
  '00000000-0000-0000-0000-0000000da003'::uuid as run_blocked;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, strat_a, 'strategist' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by)
  select client_a, agency_a, 'Sahel Dental', owner_a from fx union all
  select client_b, agency_b, 'B', owner_b from fx;
insert into client_members(client_id, user_id, agency_id)
  select client_a, strat_a, agency_a from fx union all
  select client_a, viewer_a, agency_a from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, counts_toward_usage, cost_ceiling_usd)
  select run_pass, agency_a, client_a, 'custom', 'ar', 'completed'::run_status, 'pass'::qa_verdict, '{"narrative":"Original","data":{}}'::jsonb, false, 2 from fx union all
  select run_revise, agency_a, client_a, 'custom', 'en', 'needs_revision'::run_status, 'needs_revision'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx union all
  select run_blocked, agency_a, client_a, 'custom', 'en', 'blocked'::run_status, 'blocked'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx;

-- Requesting -----------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select throws_ok($$ select request_pdf_export((select run_pass from fx), 1, false, false) $$, 'P0001', 'GP:brand_kit_missing', 'a brand kit is needed first');
select tests.clear_authentication();
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;

select tests.authenticate_as(strat_a) from fx;
create temp table ex(id uuid);
grant all on ex to authenticated, anon, service_role;
insert into ex select request_pdf_export((select run_pass from fx), 1, false, false);
select is((select request_pdf_export((select run_pass from fx), 1, false, false)), (select id from ex), 'asking again for the same file returns the one already waiting');
select isnt((select request_pdf_export((select run_pass from fx), 1, true, false)), (select id from ex), 'a different choice is a different export');
select throws_ok($$ select request_pdf_export((select run_pass from fx), 2, false, false) $$, 'P0001', 'GP:invalid_input', 'a version that does not exist');
select throws_ok($$ select request_pdf_export((select run_revise from fx), 1, false, false) $$, 'P0001', 'GP:share_needs_override', 'needs the override when QA did not pass');
select lives_ok($$ select request_pdf_export((select run_revise from fx), 1, false, true) $$, 'the override is accepted');
select throws_ok($$ select request_pdf_export((select run_blocked from fx), 1, false, true) $$, 'P0001', 'GP:share_blocked', 'a blocked report never');
select throws_ok($$ insert into pdf_exports(run_id, agency_id, client_id, version) select run_pass, agency_a, client_a, 1 from fx $$, '42501', null, 'no direct insert');
select throws_ok($$ select * from worker_claim_pdf(300) $$, '42501', null, 'people cannot call worker functions');
select is((select count(*)::int from pdf_exports), 3, 'the strategist reads their exports');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action = 'pdf.qa_override' and agency_id = (select agency_a from fx)), 1, 'an override is audited');

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select request_pdf_export((select run_pass from fx), 1, false, false) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot export');
select is((select count(*)::int from pdf_exports), 0, 'a viewer sees no exports');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select is((select count(*)::int from pdf_exports), 0, 'another agency sees none');
select tests.clear_authentication();

update pdf_exports set created_at = now() - interval '1 hour' where id = (select id from ex);

-- The worker --------------------------------------------------------------------
select tests.authenticate_service();
create temp table cl as select * from worker_claim_pdf(300);
grant all on cl to service_role, anon;
select is((select export_id from cl), (select id from ex), 'the oldest export is claimed first');
select is((select language from cl), 'ar', 'the renderer is told the report language');
select is((select attempt from cl), 1, 'the first claim is attempt 1');
select tests.clear_authentication();
select tests.authenticate_anon();
select is((select get_shared_report((select token from cl)) ->> 'narrative'), 'Original', 'the minted link opens the client view');
select tests.clear_authentication();
select tests.authenticate_service();
select is((select count(*)::int from worker_claim_pdf(300) where export_id = (select id from ex)), 0, 'a running export is not claimed again while its lease holds');
select is((select worker_finish_pdf((select id from ex), gen_random_uuid(), 'x', 10)), false, 'a stranger token cannot finish it');
select throws_ok($$ select worker_finish_pdf((select id from ex), (select lease_token from cl), 'wrong/path.pdf', 10) $$, 'P0001', 'GP:invalid_input', 'only its own file path is accepted');
select is((select worker_finish_pdf((select id from ex), (select lease_token from cl), (select agency_a::text || '/' || client_a::text || '/' || (select id from ex)::text || '.pdf' from fx), 1234)), true, 'the holder finishes it');
select tests.clear_authentication();
select is((select status || ':' || size_bytes::text from pdf_exports where id = (select id from ex)), 'ready:1234', 'the export is ready');

select tests.authenticate_anon();
select is((select get_shared_report((select token from cl))), null::jsonb, 'the internal link is revoked once the file exists');
select tests.clear_authentication();

-- Retry and failure ---------------------------------------------------------------
select tests.authenticate_service();
create temp table cl2 as select * from worker_claim_pdf(300);
select is((select worker_fail_pdf((select export_id from cl2), (select lease_token from cl2), 'render', true)), true, 'a retry puts it back');
select tests.clear_authentication();
select is((select status from pdf_exports where id = (select export_id from cl2)), 'queued', 'it is queued again');
update pdf_exports set attempts = 3, status = 'running', lease_until = now() - interval '1 minute' where id = (select export_id from cl2);
select tests.authenticate_service();
select is((select count(*)::int from worker_claim_pdf(300) where export_id = (select export_id from cl2)), 0, 'after 3 attempts it is not claimed again');
select tests.clear_authentication();
select is((select status || ':' || error from pdf_exports where id = (select export_id from cl2)), 'failed:worker_error', 'it is marked failed');

-- Files -----------------------------------------------------------------------------
select tests.authenticate_as(strat_a) from fx;
select is((select report_pdf_allowed((select agency_a::text || '/' || client_a::text || '/' || (select id from ex)::text || '.pdf' from fx))), true, 'an editor may read the file');
select tests.clear_authentication();
select tests.authenticate_as(viewer_a) from fx;
select is((select report_pdf_allowed((select agency_a::text || '/' || client_a::text || '/' || (select id from ex)::text || '.pdf' from fx))), false, 'a viewer may not');
select tests.clear_authentication();

select * from finish();
rollback;
