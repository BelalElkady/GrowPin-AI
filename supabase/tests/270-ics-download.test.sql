begin;
select plan(8);

create temp table fx as select
  tests.create_user('ics-owner@x.com') as owner_a,
  tests.create_user('ics-viewer@x.com') as viewer_a,
  '00000000-0000-0000-0000-000000027001'::uuid as agency_a,
  '00000000-0000-0000-0000-00000027ca01'::uuid as client_a,
  '00000000-0000-0000-0000-00000027a001'::uuid as run_pass,
  '00000000-0000-0000-0000-00000027a002'::uuid as run_unchecked;
grant select on fx to authenticated, anon, service_role;

insert into agencies(id, name, created_by) select agency_a, 'A', owner_a from fx;
insert into agency_members(agency_id, user_id, role)
  select agency_a, owner_a, 'owner' from fx union all
  select agency_a, viewer_a, 'viewer' from fx;
insert into clients(id, agency_id, name, created_by) select client_a, agency_a, 'Sahel Dental', owner_a from fx;
insert into client_members(client_id, user_id, agency_id) select client_a, viewer_a, agency_a from fx;
insert into runs(id, agency_id, client_id, type_key, language, status, qa_verdict, result, counts_toward_usage, cost_ceiling_usd)
  select run_pass, agency_a, client_a, 'content_calendar', 'en', 'completed'::run_status, 'pass'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx union all
  select run_unchecked, agency_a, client_a, 'content_calendar', 'en', 'completed'::run_status, 'not_checked'::qa_verdict, '{"narrative":"n","data":{}}'::jsonb, false, 2 from fx;

select tests.authenticate_as(owner_a) from fx;
select lives_ok($$ select authorize_report_download((select run_pass from fx), 1, 'ics', false, false) $$, 'a calendar file is a known format');
select throws_ok($$ select authorize_report_download((select run_pass from fx), 1, 'zip', false, false) $$, 'P0001', 'GP:invalid_input', 'nothing else is');
select throws_ok($$ select authorize_report_download((select run_unchecked from fx), 1, 'ics', false, false) $$, 'P0001', 'GP:share_needs_override', 'a report nobody checked needs the override');
select lives_ok($$ select authorize_report_download((select run_unchecked from fx), 1, 'ics', false, true) $$, 'the override is accepted');
select tests.clear_authentication();

select is((select count(*)::int from audit_events where action = 'report.downloaded' and agency_id = (select agency_a from fx) and metadata->>'format' = 'ics'), 2, 'each calendar file is audited as one');
select is((select count(*)::int from audit_events where action = 'report.qa_override' and agency_id = (select agency_a from fx) and metadata->>'format' = 'ics'), 1, 'the override is audited too');

select tests.authenticate_as(viewer_a) from fx;
select throws_ok($$ select authorize_report_download((select run_pass from fx), 1, 'ics', false, false) $$, 'P0001', 'GP:not_allowed', 'a viewer cannot download it');
select tests.clear_authentication();

select is((select count(*)::int from audit_events where action = 'report.downloaded' and agency_id = (select agency_a from fx)), 2, 'a refused download is not audited');

select * from finish();
rollback;
