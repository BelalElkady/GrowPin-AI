begin;
select plan(13);

create temp table fx as select
  tests.create_user('dl-owner@x.com') as owner_a,
  tests.create_user('dl-viewer@x.com') as viewer_a,
  tests.create_user('dl-ownerb@x.com') as owner_b,
  '00000000-0000-0000-0000-0000000e1001'::uuid as agency_a,
  '00000000-0000-0000-0000-0000000e2001'::uuid as agency_b,
  '00000000-0000-0000-0000-0000000eca01'::uuid as client_a,
  '00000000-0000-0000-0000-0000000ea001'::uuid as run_pass,
  '00000000-0000-0000-0000-0000000ea002'::uuid as run_revise,
  '00000000-0000-0000-0000-0000000ea003'::uuid as run_blocked;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agencies(id, name, created_by) select agency_b, 'B', owner_b from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, viewer_a, 'viewer' from fx union all
  select agency_b, owner_b, 'owner' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'Sahel Dental', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select client_a, viewer_a, agency_a from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, counts_toward_usage, cost_ceiling_usd)
  select run_pass, agency_a, client_a, 'custom', 'ar', 'completed'::run_status, 'pass'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx union all
  select run_revise, agency_a, client_a, 'custom', 'en', 'needs_revision'::run_status, 'needs_revision'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx union all
  select run_blocked, agency_a, client_a, 'custom', 'en', 'blocked'::run_status, 'blocked'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx;

select tests.authenticate_as(owner_a) from fx;
select throws_ok($$ select authorize_report_download((select run_pass from fx), 1, 'pptx', false, false) $$, 'P0001', 'GP:brand_kit_missing', 'a deck needs the brand kit');
select lives_ok($$ select authorize_report_download((select run_pass from fx), 1, 'xlsx', false, false) $$, 'the calendar spreadsheet does not');
select tests.clear_authentication();
insert into brand_kits(agency_id, display_name, primary_color, accent_color) select agency_a, 'Nile Studio', '#112233', '#ffaa00' from fx;

select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select authorize_report_download((select run_pass from fx), 1, 'pptx', true, false) $$, 'a passed report downloads');
select throws_ok($$ select authorize_report_download((select run_pass from fx), 1, 'docx', false, false) $$, 'P0001', 'GP:invalid_input', 'only known formats');
select throws_ok($$ select authorize_report_download((select run_pass from fx), 2, 'pptx', false, false) $$, 'P0001', 'GP:invalid_input', 'a version that does not exist');
select throws_ok($$ select authorize_report_download((select run_revise from fx), 1, 'pptx', false, false) $$, 'P0001', 'GP:share_needs_override', 'needs the override when QA did not pass');
select lives_ok($$ select authorize_report_download((select run_revise from fx), 1, 'xlsx', false, true) $$, 'the override is accepted');
select throws_ok($$ select authorize_report_download((select run_blocked from fx), 1, 'pptx', false, true) $$, 'P0001', 'GP:share_blocked', 'a blocked report never');
select tests.clear_authentication();
select is((select count(*)::int from audit_events where action = 'report.downloaded' and agency_id = (select agency_a from fx)), 3, 'every download is audited');
select is((select count(*)::int from audit_events where action = 'report.qa_override' and agency_id = (select agency_a from fx)), 1, 'an override is audited on its own too');

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select authorize_report_download((select run_pass from fx), 1, 'pptx', false, false) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot download');
select tests.clear_authentication();
select tests.authenticate_as(owner_b) from fx;
select throws_ok($$ select authorize_report_download((select run_pass from fx), 1, 'pptx', false, false) $$, 'P0001', 'GP:not_allowed', 'nor can another agency');
select tests.clear_authentication();
select tests.authenticate_anon();
select throws_ok($$ select authorize_report_download('00000000-0000-0000-0000-0000000ea001', 1, 'pptx', false, false) $$, '42501', null, 'nor a visitor');
select tests.clear_authentication();

select * from finish();
rollback;
